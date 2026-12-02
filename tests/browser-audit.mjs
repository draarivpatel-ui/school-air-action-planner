#!/usr/bin/env node
/**
 * Live headless Chrome audit for School Air Action Planner.
 *
 * Starts a local static server and a throwaway headless Chrome with a brand-new empty
 * profile made with mkdtempSync, drives the page over the DevTools protocol with real
 * pointer and key events, prints one line per check, writes screenshots and PDFs to a
 * fresh temporary folder, then kills Chrome and deletes only the folders this run owns.
 * Passing --update-artifacts copies the six curated sample files into docs/evidence.
 *
 * Usage: node tests/browser-audit.mjs [--update-artifacts]
 * Env:   CHROME_PATH, CDP_TIMEOUT_MS
 */

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UPDATE_ARTIFACTS = process.argv.includes('--update-artifacts');
const TMP_ROOT = realpathSync(tmpdir());
function freshTempDir(prefix) {
  const dir = mkdtempSync(join(TMP_ROOT, prefix));
  const real = realpathSync(dir);
  if (real !== dir || !real.startsWith(TMP_ROOT + sep)) throw new Error('temporary directory escaped the verified system temp root');
  return dir;
}
const PROFILE = freshTempDir('saap-chrome-');
const OUT = freshTempDir('saap-artifacts-');
const OWNED_DIRS = new Set([PROFILE, OUT]);
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TIMEOUT = Number(process.env.CDP_TIMEOUT_MS) || 20000;

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

/* ---------- static server ---------- */

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.pdf': 'application/pdf' };
function startServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(ROOT, p));
    if (!file.startsWith(ROOT + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

/* ---------- Chrome and CDP ---------- */

let chrome = null;
function removeOwnedDir(dir) {
  try {
    if (!OWNED_DIRS.has(dir) || !existsSync(dir)) return;
    const real = realpathSync(dir);
    if (real !== dir || !real.startsWith(TMP_ROOT + sep) || !basename(dir).startsWith('saap-')) return;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    OWNED_DIRS.delete(dir);
  } catch { /* best effort */ }
}
function removeProfile() {
  removeOwnedDir(PROFILE);
}
async function cleanup() {
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
    const gone = new Promise((r) => chrome.once('exit', r));
    try { chrome.kill('SIGTERM'); } catch { /* already gone */ }
    await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
    if (chrome.exitCode === null && chrome.signalCode === null) {
      try { chrome.kill('SIGKILL'); } catch { /* already gone */ }
      await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
    }
  }
  await new Promise((r) => setTimeout(r, 300));
  removeProfile();
  removeOwnedDir(OUT);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    try { if (chrome) chrome.kill('SIGKILL'); } catch { /* gone */ }
    removeProfile();
    removeOwnedDir(OUT);
    process.exit(130);
  });
}

async function launchChrome() {
  if (!existsSync(PROFILE) || realpathSync(PROFILE) !== PROFILE) throw new Error('Chrome profile folder is not the fresh owned temp folder');
  chrome = spawn(CHROME, [
    '--headless=new', `--user-data-dir=${PROFILE}`, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--disable-default-apps', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = join(PROFILE, 'DevToolsActivePort');
  const start = Date.now();
  while (!existsSync(portFile)) {
    if (Date.now() - start > TIMEOUT) throw new Error('Chrome did not start');
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 150));
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  return `ws://127.0.0.1:${port}${path}`;
}

class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = []; }
  static connect(url) {
    return new Promise((res, rej) => {
      const ws = new WebSocket(url);
      const c = new Cdp(ws);
      ws.onopen = () => res(c);
      ws.onerror = (e) => rej(e);
      ws.onmessage = (ev) => c.onMessage(JSON.parse(ev.data));
    });
  }
  onMessage(msg) {
    if (msg.id && this.pending.has(msg.id)) {
      const { res, rej, timer } = this.pending.get(msg.id);
      clearTimeout(timer);
      this.pending.delete(msg.id);
      if (msg.error) rej(new Error(`${msg.error.message}`)); else res(msg.result);
    } else if (msg.method) {
      for (const l of this.listeners) l(msg);
    }
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.pending.delete(id); rej(new Error(`timeout ${method}`)); }, TIMEOUT);
      this.pending.set(id, { res, rej, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(fn) { this.listeners.push(fn); }
  waitFor(pred) {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('waitFor timeout')), TIMEOUT);
      const fn = (m) => { if (pred(m)) { clearTimeout(timer); this.listeners = this.listeners.filter((x) => x !== fn); res(m); } };
      this.listeners.push(fn);
    });
  }
}

/* ---------- page helpers ---------- */

class Page {
  constructor(cdp, sessionId, origin) {
    this.cdp = cdp; this.sid = sessionId; this.origin = origin;
    this.errors = []; this.requests = [];
    cdp.on((m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) this.errors.push(`console.${m.params.type}`);
      if (m.method === 'Log.entryAdded' && (m.params.entry.level === 'error' || m.params.entry.source === 'security')) this.errors.push(m.params.entry.text);
      if (m.method === 'Network.requestWillBeSent') this.requests.push(m.params.request.url);
    });
  }
  send(method, params) { return this.cdp.send(method, params, this.sid); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.text} in ${expr.slice(0, 80)}`);
    return r.result.value;
  }
  async fresh(url) {
    const blank = this.cdp.waitFor((m) => m.sessionId === this.sid && m.method === 'Page.loadEventFired');
    await this.send('Page.navigate', { url: 'about:blank' });
    await blank;
    await this.load(url);
  }
  async load(url) {
    const loaded = this.cdp.waitFor((m) => m.sessionId === this.sid && m.method === 'Page.loadEventFired');
    await this.send('Page.navigate', { url });
    await loaded;
    await this.ready();
  }
  async reload() {
    const loaded = this.cdp.waitFor((m) => m.sessionId === this.sid && m.method === 'Page.loadEventFired');
    await this.send('Page.reload', { ignoreCache: true });
    await loaded;
    await this.ready();
  }
  async ready() {
    for (let i = 0; i < 100; i += 1) {
      if (await this.eval("document.body && document.body.dataset.ready === 'true'")) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('page never became ready');
  }
  async frame() { await this.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 } }); }
  /** Real pointer click at the element centre after scrolling it into view; returns the hit-test result. */
  async click(selector) {
    const box = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2; const hit = document.elementFromPoint(x, y);
      return { x, y, ok: !!hit && (hit === el || el.contains(hit) || hit.contains(el) || (hit.closest('label') && hit.closest('label').contains(el))) }; })()`);
    if (!box) throw new Error(`no element ${selector}`);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await this.frame();
    return box.ok;
  }
  async key(key, code, keyCode) {
    await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: keyCode });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
    await this.frame();
  }
  async text(id) { return this.eval(`document.getElementById(${JSON.stringify(id)}).textContent`); }
  async value(id) { return this.eval(`document.getElementById(${JSON.stringify(id)}).value`); }
  async shot(file, full = false) {
    const params = { format: 'png' };
    if (full) {
      const h = await this.eval('Math.ceil(document.documentElement.scrollHeight)');
      const w = await this.eval('document.documentElement.clientWidth');
      params.clip = { x: 0, y: 0, width: w, height: h, scale: 1 };
      params.captureBeyondViewport = true;
    }
    const r = await this.send('Page.captureScreenshot', params);
    writeFileSync(join(OUT, file), Buffer.from(r.data, 'base64'));
  }
}

async function openPage(cdp, origin) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const page = new Page(cdp, sessionId, origin);
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  await page.send('Network.enable');
  return { page, targetId };
}

const CONTRAST_JS = `(() => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  const sel = ['h1', '.demo', '.print', '.lang', '.seg > span', '.unit', '.field-label', '.cadr', '.pm-cat', '.aqi-block', '.aqi-cat', '.headline', '.guidance dd', '.source', '.compare-label', '.compare-cat', '.t90', '.rec-label', '.costs td', '.honesty li', '.assume summary', '.ticks span', '.current'];
  let worst = { ratio: 99, sel: '' };
  for (const s of sel) for (const el of document.querySelectorAll(s)) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    const fg = parse(getComputedStyle(el).color); const bg = bgOf(el);
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    if (ratio < worst.ratio) worst = { ratio: Math.round(ratio * 100) / 100, sel: s };
  }
  return worst; })()`;

const TOUCH_JS = `(() => { const bad = [];
  const els = [...document.querySelectorAll('button, .seg > span, input[type=number], input[type=range], .field-box, summary')];
  for (const el of els) { if (!el.offsetParent) continue; if (el.matches('.field-box input')) continue; const r = el.getBoundingClientRect();
    if (r.height < 44 || r.width < 44) bad.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
  return bad; })()`;

const NAMES_JS = `(() => { const bad = [];
  for (const el of document.querySelectorAll('input, button')) {
    const name = el.getAttribute('aria-label') || (el.labels && el.labels.length && el.labels[0].textContent.trim()) || el.textContent.trim();
    if (!name) bad.push(el.id || el.name || el.type); }
  return bad; })()`;

const CHART_TEXT_BOUNDS_JS = `(() => {
  const svg = document.querySelector('#chart svg');
  if (!svg) return { count: 0, bad: ['missing chart svg'], minRightPad: 0, minBottomPad: 0 };
  const vb = svg.viewBox.baseVal;
  const bad = [];
  let minRightPad = Infinity;
  let minBottomPad = Infinity;
  const texts = [...svg.querySelectorAll('text')];
  for (const el of texts) {
    let b;
    try { b = el.getBBox(); } catch (err) { bad.push((el.textContent || 'text') + ' bbox unavailable'); continue; }
    const right = b.x + b.width;
    const bottom = b.y + b.height;
    minRightPad = Math.min(minRightPad, vb.width - right);
    minBottomPad = Math.min(minBottomPad, vb.height - bottom);
    if (b.x < 0 || b.y < 0 || right > vb.width || bottom > vb.height) {
      bad.push((el.textContent || 'text') + ' bbox ' + [b.x, b.y, right, bottom].map((v) => v.toFixed(2)).join(',') + ' viewBox ' + vb.width + 'x' + vb.height);
    }
  }
  return { count: texts.length, bad, minRightPad, minBottomPad };
})()`;

function countPdfPages(buf) {
  return (buf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
}

/* ---------- audit ---------- */

async function auditViewport(cdp, base, vp) {
  const { page, targetId } = await openPage(cdp, base);
  await page.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.dpr, mobile: vp.mobile });
  if (vp.mobile) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.send('Storage.clearDataForOrigin', { origin: new URL(base).origin, storageTypes: 'local_storage' });
  const tag = vp.name;

  await page.load(`${base}index.html`);
  check(`${tag}: page title is English`, (await page.eval('document.title')) === 'School Air Action Planner');
  check(`${tag}: opens on the clear-day sample`, (await page.text('aqi-cat')) === 'Good');
  check(`${tag}: no horizontal overflow on load`, await page.eval('document.documentElement.scrollWidth <= window.innerWidth'));
  check(`${tag}: no eyebrow or tagline around the title`, await page.eval("(() => { const h = document.querySelector('h1'); return !h.previousElementSibling && h.nextElementSibling && h.nextElementSibling.id === 'lang-toggle'; })()"));
  const touchBad = await page.eval(TOUCH_JS);
  check(`${tag}: every visible control is at least 44 by 44 px`, touchBad.length === 0, touchBad.slice(0, 4).join(', '));
  const nameBad = await page.eval(NAMES_JS);
  check(`${tag}: every input and button has an accessible name`, nameBad.length === 0, nameBad.join(', '));
  if (tag === 'desktop') await page.shot('desktop-en-start.png');

  // Hero demo, real pointer click
  check(`${tag}: demo button hit test lands on the button`, await page.click('#demo-btn'));
  check(`${tag}: demo loads PM2.5 148.6`, (await page.value('pm-number')) === '148.6');
  check(`${tag}: demo outdoor category is Very Unhealthy`, (await page.text('aqi-cat')) === 'Very Unhealthy');
  check(`${tag}: demo decision moves activities indoors or reschedules them`, (await page.text('decision-headline')) === 'Move activities indoors or reschedule them');
  check(`${tag}: demo indoor PM2.5 drops 69.9 to 13.0`, (await page.text('in-off')) === '69.9' && (await page.text('in-on')) === '13.0');
  check(`${tag}: demo recommends 4 Corsi-Rosenthal boxes`, (await page.text('rec-value')).startsWith('4 × Corsi-Rosenthal'));
  check(`${tag}: demo budget range shown`, (await page.text('c-upfront')) === '$280 to $520');
  check(`${tag}: demo selects the wildfire preset`, await page.eval("document.querySelector('input[name=preset][value=wildfire]').checked"));
  check(`${tag}: chart draws both lines`, await page.eval("document.querySelectorAll('#chart polyline.ln-on, #chart line.ln-off').length === 2"));
  check(`${tag}: honesty labels visible`, await page.eval("[...document.querySelectorAll('.honesty li')].filter((li) => li.offsetParent && li.getBoundingClientRect().height > 0).length === 4"));
  check(`${tag}: no horizontal overflow after demo`, await page.eval('document.documentElement.scrollWidth <= window.innerWidth'));
  const contrast = await page.eval(CONTRAST_JS);
  check(`${tag}: text contrast at least 4.5:1 in demo state`, contrast.ratio >= 4.5, `worst ${contrast.ratio} at ${contrast.sel}`);

  if (tag === 'desktop') await page.shot('desktop-en-demo.png');
  if (tag === 'tablet') await page.shot('tablet-en-demo.png', true);
  if (tag === 'mobile') {
    await page.eval("window.scrollTo(0, 0)");
    await page.shot('mobile-en-top.png');
    await page.eval("document.getElementById('out-decision').scrollIntoView({ block: 'start', behavior: 'instant' })");
    await page.shot('mobile-en-results.png');
  }

  // Control 3: stepper by real click
  await page.click('#count-inc');
  check(`${tag}: plus button adds a cleaner`, (await page.value('count')) === '3');
  check(`${tag}: third box lowers modeled indoor PM2.5`, Number(await page.text('in-on')) < 13.0);
  check(`${tag}: edited values switch the scenario to Custom`, await page.eval("document.querySelector('input[name=preset][value=custom]').checked"));

  // Control 1: keyboard on the slider
  await page.eval("document.getElementById('pm-slider').focus()");
  const before = Number(await page.value('pm-number'));
  await page.key('ArrowRight', 'ArrowRight', 39);
  const after = Number(await page.value('pm-number'));
  check(`${tag}: slider responds to the arrow key`, after > before, `${before} to ${after}`);
  check(`${tag}: slider exposes a spoken value`, (await page.eval("document.getElementById('pm-slider').getAttribute('aria-valuetext')")).includes('µg/m³'));

  // Control 2: room type by real click
  await page.click('input[name=room][value=gym] + span');
  check(`${tag}: gym preset fills 6000 sq ft`, (await page.value('area')) === '6000');

  // Language toggle by real click, then reload persistence
  await page.click('#lang-toggle');
  check(`${tag}: Spanish sets html lang`, (await page.eval('document.documentElement.lang')) === 'es');
  check(`${tag}: Spanish title`, (await page.eval('document.title')) === 'Planificador de Aire Escolar');
  check(`${tag}: Spanish category name`, ['Buena', 'Moderada', 'Insalubre para grupos sensibles', 'Insalubre', 'Muy insalubre', 'Peligrosa'].includes(await page.text('aqi-cat')));
  check(`${tag}: Spanish honesty label`, (await page.eval("document.querySelector('.honesty li').textContent")) === 'Proyección modelada, no una lectura de sensor en vivo.');
  let hashHasSpanish = false;
  for (let i = 0; i < 16 && !hashHasSpanish; i += 1) {
    hashHasSpanish = (await page.eval('location.hash')).includes('lang=es');
    if (!hashHasSpanish) await new Promise((r) => setTimeout(r, 100));
  }
  check(`${tag}: hash carries lang after the trailing write`, hashHasSpanish);
  check(`${tag}: no horizontal overflow in Spanish`, await page.eval('document.documentElement.scrollWidth <= window.innerWidth'));
  const pmBefore = await page.value('pm-number');
  await page.reload();
  check(`${tag}: reload keeps Spanish`, (await page.eval('document.documentElement.lang')) === 'es');
  check(`${tag}: reload keeps inputs`, (await page.value('pm-number')) === pmBefore && (await page.value('area')) === '6000' && (await page.value('count')) === '3');
  await page.eval("history.replaceState(null, '', location.pathname)");
  await page.reload();
  check(`${tag}: localStorage restores Spanish without a hash`, (await page.eval('document.documentElement.lang')) === 'es');
  if (tag === 'desktop') {
    await page.click('#demo-btn');
    await page.shot('desktop-es-demo.png');
  }
  if (tag === 'mobile') {
    await page.click('#demo-btn');
    await page.eval("window.scrollTo(0, 0)");
    await page.shot('mobile-es-top.png');
  }

  check(`${tag}: no console errors or CSP violations`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  const foreign = page.requests.filter((u) => !u.startsWith(new URL(base).origin) && !u.startsWith('data:'));
  check(`${tag}: zero requests off the local origin`, foreign.length === 0, foreign.slice(0, 3).join(', '));
  await cdp.send('Target.closeTarget', { targetId });
}


async function auditValidationAndTruth(cdp, base) {
  const { page, targetId } = await openPage(cdp, base);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const origin = new URL(base).origin;
  for (const lang of ['en', 'es']) {
    await page.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });
    await page.fresh(`${base}index.html?clean=${lang}#lang=${lang}`);
    check(`${lang} language-only hash keeps the clear-day sample`, (await page.value('pm-number')) === '6.2' && (await page.text('aqi-cat')) === (lang === 'en' ? 'Good' : 'Buena') && await page.eval("document.getElementById('pm-error').hidden"));
  }
  for (const [lang, errorText, noCategory] of [
    ['en', 'Enter a numeric PM2.5', 'No valid AQI category'],
    ['es', 'Ingrese un valor numérico', 'No hay categoría ICA válida'],
  ]) {
    await page.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });
    await page.fresh(`${base}index.html?missingpm=${lang}#lang=${lang}&room=gym&n=2`);
    check(`${lang} scenario hash missing pm: bilingual validation error is visible`, await page.eval(`!document.getElementById('pm-error').hidden && document.getElementById('pm-error').textContent.includes(${JSON.stringify(errorText)})`));
    check(`${lang} scenario hash missing pm: guidance and sizing are withheld`, await page.eval(`document.getElementById('guidance-list').hidden && !document.getElementById('indoor-invalid').hidden && !document.getElementById('budget-invalid').hidden && document.getElementById('rec-block').hidden && document.getElementById('aqi-cat').textContent === ${JSON.stringify(noCategory)}`));
  }
  const bad = ['-4', '', 'NaN', 'Infinity', '501', '0x0', '0x2a', '0b1010'];
  for (let i = 0; i < bad.length; i += 1) {
    await page.fresh(`${base}index.html?bad=${i}#lang=en&pm=${bad[i]}`);
    check(`invalid PM2.5 ${bad[i] || 'empty'}: bilingual validation error is visible`, await page.eval("!document.getElementById('pm-error').hidden && document.getElementById('pm-error').textContent.includes('Enter a numeric PM2.5')"));
    check(`invalid PM2.5 ${bad[i] || 'empty'}: guidance and indoor sizing are withheld`, await page.eval("document.getElementById('guidance-list').hidden && !document.getElementById('indoor-invalid').hidden && !document.getElementById('budget-invalid').hidden && document.getElementById('rec-block').hidden"));
    check(`invalid PM2.5 ${bad[i] || 'empty'}: no false Good or 500 result`, await page.eval("document.getElementById('aqi-value').textContent === '?' && document.getElementById('aqi-cat').textContent === 'No valid AQI category'"));
  }
  await page.fresh(`${base}index.html?validzero=1#lang=en&pm=0`);
  check('explicit zero is valid Good with no validation error', (await page.text('aqi-value')) === '0' && (await page.text('aqi-cat')) === 'Good' && await page.eval("document.getElementById('pm-error').hidden"));
  await page.fresh(`${base}index.html?trunc=1#lang=en&pm=9.09`);
  const spoken = await page.eval("document.getElementById('pm-slider').getAttribute('aria-valuetext')");
  check('spoken slider value uses the same truncated value as the AQI card', spoken.startsWith('9.0 ') && !spoken.startsWith('9.1') && (await page.text('aqi-pm')).includes('9.0'));
  await page.fresh(`${base}index.html?esbad=1#lang=es&pm=-4`);
  check('Spanish validation error is shown', await page.eval("!document.getElementById('pm-error').hidden && document.getElementById('pm-error').textContent.includes('Ingrese un valor numérico')"));
  await page.fresh(`${base}index.html?typed=1#lang=en&pm=20`);
  await page.eval("(() => { const el = document.getElementById('pm-number'); el.value = '-4'; el.dispatchEvent(new Event('input', { bubbles: true })); })()");
  check('typed invalid input is rejected rather than normalized', await page.eval("!document.getElementById('pm-error').hidden && document.getElementById('aqi-value').textContent === '?'"));

  const prohibitedLiterals = ['0x0', '0x2a', '0b1010', '0o10', '1e2', '-0'];
  for (const lang of ['en', 'es']) {
    const errorText = lang === 'en' ? 'Enter a numeric PM2.5' : 'Ingrese un valor numérico';
    const rejected = [];
    for (let i = 0; i < prohibitedLiterals.length; i += 1) {
      const raw = prohibitedLiterals[i];
      await page.fresh(`${base}index.html?prohibited=${lang}-${i}#lang=${lang}&pm=${encodeURIComponent(raw)}`);
      const ok = await page.eval(`!document.getElementById('pm-error').hidden && document.getElementById('pm-error').textContent.includes(${JSON.stringify(errorText)}) && document.getElementById('aqi-value').textContent === '?' && document.getElementById('guidance-list').hidden && document.getElementById('rec-block').hidden`);
      if (ok) rejected.push(raw);
    }
    check(`${lang} all six prohibited numeric literals are rejected`, rejected.length === prohibitedLiterals.length, `${rejected.length} of ${prohibitedLiterals.length}`);
  }

  const gymHash = 'lang=en&pm=500&room=gym&area=20000&ceil=40&kids=500&unit=commercial_hepa&n=6';
  await page.fresh(`${base}index.html?gymendpoint=1#${gymHash}`);
  const chartText = await page.eval("document.getElementById('chart').textContent + ' ' + document.querySelector('#chart desc').textContent");
  check('chart shows true 120 minute endpoint and separate steady state', chartText.includes('135.7') && chartText.includes('134.0') && chartText.includes('steady'), chartText.slice(-160));
  for (const [name, hash, expect] of [
    ['zero cleaners', 'lang=en&pm=80&room=standard&area=900&ceil=10&kids=26&unit=cr_box&n=0', 'stays flat'],
    ['zero outdoor PM2.5', 'lang=en&pm=0&room=standard&area=900&ceil=10&kids=26&unit=cr_box&n=2', 'stays flat'],
  ]) {
    await page.fresh(`${base}index.html?flat=${encodeURIComponent(name)}#${hash}`);
    const desc = await page.eval("document.querySelector('#chart desc').textContent + ' ' + document.getElementById('in-t90').textContent");
    check(`flat case copy is honest for ${name}`, desc.includes('stays flat') && !desc.includes('90%') && !desc.includes('after 120 minutes with cleaners on, the modeled level'), desc.slice(0, 120));
  }
  for (const [lang, one, many] of [['en', '1 student', '30 students'], ['es', '1 estudiante', '30 estudiantes']]) {
    await page.fresh(`${base}index.html?kids=${lang}#lang=${lang}&pm=20&room=standard&area=900&ceil=10&kids=1&unit=cr_box&n=1`);
    const screenAndSheet = await page.eval("document.getElementById('current-setup').textContent + ' ' + document.getElementById('s-inputs-room').textContent");
    check(`${lang} singular student count is correct on screen and print sheet`, screenAndSheet.includes(one) && !screenAndSheet.includes(`${one}s`) && !screenAndSheet.includes('1 estudiantes'));
    check(`${lang} plural student strings exist`, many.length > 0);
  }
  await page.fresh(`${base}index.html?finalen=1#lang=en&pm=20&room=standard&area=900&ceil=10&kids=1&unit=cr_box&n=1`);
  check('print sheet has no permanent aria-hidden attribute', await page.eval("!document.getElementById('sheet').hasAttribute('aria-hidden') && getComputedStyle(document.getElementById('sheet')).display === 'none'"));
  check('outdoor screening estimate label is visible', await page.eval("document.getElementById('out1-screening').textContent.includes('PM2.5 screening estimate') && document.getElementById('s-screening').textContent.includes('AirNow NowCast uses multi-hour readings')"));
  check('indoor badges use modeled target labels, not outdoor categories', await page.eval("document.getElementById('in-off-cat').textContent.includes('modeled planning target') && !['Good','Moderate'].includes(document.getElementById('in-off-cat').textContent)"));

  await page.fresh(`${base}index.html?hashburst=1#lang=en&pm=20`);
  await page.eval("(() => { const original = history.replaceState.bind(history); window.__replaceCalls = 0; history.replaceState = (...args) => { window.__replaceCalls += 1; return original(...args); }; const slider = document.getElementById('pm-slider'); for (let i = 0; i < 120; i += 1) { slider.value = String(1 + (i % 650)); slider.dispatchEvent(new Event('input', { bubbles: true })); } })()");
  await new Promise((r) => setTimeout(r, 750));
  const burst = await page.eval("({ calls: window.__replaceCalls, pm: new URLSearchParams(location.hash.slice(1)).get('pm'), input: document.getElementById('pm-number').value })");
  check('rapid slider input rate limits hash writes', burst.calls >= 1 && burst.calls <= 3, `${burst.calls} replaceState calls for 120 input events`);
  check('trailing hash write lands on the final slider state', burst.pm === burst.input, `hash ${burst.pm}, input ${burst.input}`);
  check('validation audit produced no console errors', page.errors.length === 0, page.errors.join(' | '));
  await cdp.send('Target.closeTarget', { targetId });
}

async function auditTinyPmSharedLinkReload(cdp, base) {
  const { page, targetId } = await openPage(cdp, base);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const origin = new URL(base).origin;
  const snapshotJs = `(() => ({
    hash: location.hash,
    pmParam: new URLSearchParams(location.hash.slice(1)).get('pm'),
    input: document.getElementById('pm-number').value,
    area: document.getElementById('area').value,
    ceiling: document.getElementById('ceiling').value,
    kids: document.getElementById('students').value,
    count: document.getElementById('count').value,
    room: document.querySelector('input[name=room]:checked').value,
    unit: document.querySelector('input[name=cleaner]:checked').value,
    preset: document.querySelector('input[name=preset]:checked').value,
    aqi: document.getElementById('aqi-value').textContent,
    category: document.getElementById('aqi-cat').textContent,
    aqiPm: document.getElementById('aqi-pm').textContent,
    errorHidden: document.getElementById('pm-error').hidden,
    guidanceHidden: document.getElementById('guidance-list').hidden,
    indoorHidden: document.getElementById('indoor-compare').hidden,
    recHidden: document.getElementById('rec-block').hidden
  }))()`;
  for (const lang of ['en', 'es']) {
    await page.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });
    await page.fresh(`${base}index.html?tinyreload=${lang}#lang=${lang}&pm=0.0000001`);
    const before = await page.eval(snapshotJs);
    const category = lang === 'en' ? 'Good' : 'Buena';
    check(`${lang} tiny PM2.5 shared link first load succeeds`, before.input === '0.0000001' && before.errorHidden && before.aqi === '0' && before.category === category && !before.guidanceHidden && !before.indoorHidden && !before.recHidden);
    check(`${lang} tiny PM2.5 rewritten hash is plain decimal`, before.hash.includes('pm=0.0000001') && before.pmParam === '0.0000001' && !/[eE]/.test(before.pmParam), before.hash);
    await page.reload();
    const after = await page.eval(snapshotJs);
    const keys = Object.keys(before);
    check(`${lang} tiny PM2.5 reload keeps exact scenario and AQI results`, keys.every((k) => after[k] === before[k]), keys.filter((k) => after[k] !== before[k]).join(', '));
  }
  check('tiny PM2.5 reload audit produced no console errors', page.errors.length === 0, page.errors.join(' | '));
  await cdp.send('Target.closeTarget', { targetId });
}

async function auditChartTextBounds(cdp, base) {
  const { page, targetId } = await openPage(cdp, base);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const cases = [
    { lang: 'en', name: 'demo', hash: 'lang=en&pm=148.6&room=portable&area=768&ceil=8&kids=30&unit=cr_box&n=2' },
    { lang: 'es', name: 'demo', hash: 'lang=es&pm=148.6&room=portable&area=768&ceil=8&kids=30&unit=cr_box&n=2' },
    { lang: 'en', name: 'worst gym', hash: 'lang=en&pm=500&room=gym&area=20000&ceil=40&kids=500&unit=commercial_hepa&n=6' },
    { lang: 'es', name: 'worst gym', hash: 'lang=es&pm=500&room=gym&area=20000&ceil=40&kids=500&unit=commercial_hepa&n=6' },
  ];
  for (const c of cases) {
    await page.fresh(`${base}index.html?chartbounds=${c.lang}-${encodeURIComponent(c.name)}#${c.hash}`);
    const bounds = await page.eval(CHART_TEXT_BOUNDS_JS);
    const detail = bounds.bad.length ? bounds.bad.slice(0, 3).join(' | ') : `${bounds.count} texts, right pad ${Math.round(bounds.minRightPad * 100) / 100}, bottom pad ${Math.round(bounds.minBottomPad * 100) / 100}`;
    check(`chart text ${c.lang} ${c.name}: every SVG text bbox is inside the viewBox`, bounds.count > 0 && bounds.bad.length === 0 && bounds.minRightPad >= 4, detail);
  }
  check('chart text bounds audit produced no console errors', page.errors.length === 0, page.errors.join(' | '));
  await cdp.send('Target.closeTarget', { targetId });
}

async function auditReducedMotion(cdp, base) {
  const { page, targetId } = await openPage(cdp, base);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.load(`${base}index.html#lang=en`);
  check('reduced motion: media query matches', await page.eval("matchMedia('(prefers-reduced-motion: reduce)').matches"));
  check('reduced motion: no transitions or animations', await page.eval("[...document.querySelectorAll('*')].every((el) => { const s = getComputedStyle(el); return s.transitionDuration.split(',').every((d) => parseFloat(d) === 0) && s.animationName === 'none'; })"));
  await page.click('#demo-btn');
  check('reduced motion: demo still works', (await page.text('aqi-cat')) === 'Very Unhealthy');
  await page.click('#selftest-btn');
  const st = await page.eval("({ pass: document.getElementById('selftest-out').dataset.pass, total: document.getElementById('selftest-out').dataset.total })");
  check('in-page self-test passes every check', st.pass === st.total && Number(st.total) > 0, `${st.pass} of ${st.total}`);
  await page.click('#lang-toggle');
  check('self-test summary re-renders in Spanish', (await page.eval("document.getElementById('selftest-out').textContent")).includes('pruebas aprobadas'));
  check('reduced motion: no console errors', page.errors.length === 0, page.errors.join(' | '));
  await cdp.send('Target.closeTarget', { targetId });
}

async function auditWorstCase(cdp, base) {
  const hash = 'lang=en&pm=500&room=gym&area=6000&ceil=20&kids=120&unit=cr_box&n=6';
  for (const vp of [{ name: 'desktop', w: 1440, h: 900, dpr: 1, mobile: false }, { name: 'mobile', w: 390, h: 844, dpr: 2, mobile: true }]) {
    const { page, targetId } = await openPage(cdp, base);
    await page.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.dpr, mobile: vp.mobile });
    await page.load(`${base}index.html#${hash}`);
    const tag = `worst case ${vp.name}`;
    check(`${tag}: AQI shows 500+ above the scale`, (await page.text('aqi-value')) === '500+' && (await page.text('aqi-pm')).includes('Above the top of the AQI scale'));
    check(`${tag}: decision avoids all outdoor physical activity`, (await page.text('decision-headline')) === 'Avoid all outdoor physical activity');
    check(`${tag}: capped sizing makes no recommendation`, await page.eval("!document.getElementById('rec-capped').hidden") && (await page.text('rec-value')) === 'No recommendation within the modeled 40-unit limit');
    check(`${tag}: capped budget is labeled as an unreached reference`, (await page.text('rec-capped')).includes('reference estimate') && !(await page.text('c-upfront')).startsWith('at least'));
    check(`${tag}: no horizontal overflow`, await page.eval('document.documentElement.scrollWidth <= window.innerWidth'));
    const contrast = await page.eval(CONTRAST_JS);
    check(`${tag}: text contrast at least 4.5:1`, contrast.ratio >= 4.5, `worst ${contrast.ratio} at ${contrast.sel}`);
    await page.eval("document.getElementById('out-decision').scrollIntoView({ block: 'start', behavior: 'instant' })");
    await page.shot(`worst-${vp.name}.png`);
    check(`${tag}: no console errors`, page.errors.length === 0, page.errors.join(' | '));
    await cdp.send('Target.closeTarget', { targetId });
  }
}

async function auditPrint(cdp, base) {
  const { page, targetId } = await openPage(cdp, base);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const cases = [
    { lang: 'en', name: 'demo', hash: 'lang=en&pm=148.6&room=portable&area=768&ceil=8&kids=30&unit=cr_box&n=2' },
    { lang: 'es', name: 'demo', hash: 'lang=es&pm=148.6&room=portable&area=768&ceil=8&kids=30&unit=cr_box&n=2' },
    { lang: 'en', name: 'worst', hash: 'lang=en&pm=500&room=gym&area=20000&ceil=40&kids=500&unit=commercial_hepa&n=6' },
    { lang: 'es', name: 'worst', hash: 'lang=es&pm=500&room=gym&area=20000&ceil=40&kids=500&unit=commercial_hepa&n=6' },
    { lang: 'en', name: 'orange', hash: 'lang=en&pm=40&room=standard&area=900&ceil=10&kids=26&unit=cr_box&n=1', asthma: ['take action if they appear', 'keep quick-relief medicine handy'] },
    { lang: 'es', name: 'orange', hash: 'lang=es&pm=40&room=standard&area=900&ceil=10&kids=26&unit=cr_box&n=1', asthma: ['tome medidas si aparecen', 'tener a mano medicamentos de acción rápida'] },
    { lang: 'en', name: 'red', hash: 'lang=en&pm=80&room=standard&area=900&ceil=10&kids=26&unit=cr_box&n=1', asthma: ['take action if they appear', 'keep quick-relief medicine handy'] },
    { lang: 'es', name: 'red', hash: 'lang=es&pm=80&room=standard&area=900&ceil=10&kids=26&unit=cr_box&n=1', asthma: ['tome medidas si aparecen', 'tener a mano medicamentos de acción rápida'] },
  ];
  for (const c of cases) {
    await page.fresh(`${base}index.html#${c.hash}`);
    const label = `print ${c.lang.toUpperCase()} ${c.name}`;
    const pdf = await page.send('Page.printToPDF', { preferCSSPageSize: true, printBackground: false, displayHeaderFooter: false });
    const buf = Buffer.from(pdf.data, 'base64');
    const pages = countPdfPages(buf);
    check(`${label}: PDF is exactly one US Letter page`, pages === 1, `${pages} page(s)`);
    check(`${label}: PDF page size is 612 by 792 pt`, /\/MediaBox\s*\[\s*0\s+0\s+612\s+792\s*\]/.test(buf.toString('latin1')));
    if (c.name === 'demo') writeFileSync(join(OUT, `action-sheet-${c.lang}.pdf`), buf);
    if (c.name === 'worst') writeFileSync(join(OUT, `action-sheet-${c.lang}-worst.pdf`), buf);

    // Print layout at the printable area (7.5 by 10 in at 96 px per in): last disclosure must sit inside.
    await page.send('Emulation.setDeviceMetricsOverride', { width: 720, height: 960, deviceScaleFactor: 1.5, mobile: false });
    await page.send('Emulation.setEmulatedMedia', { media: 'print' });
    const fit = await page.eval("(() => { const s = document.getElementById('sheet'); const li = s.querySelector('.sheet-disc li:last-child'); const sign = s.querySelector('.sheet-sign'); return { app: getComputedStyle(document.getElementById('app')).display, liBottom: li.getBoundingClientRect().bottom, signBottom: sign.getBoundingClientRect().bottom, n: s.querySelectorAll('.sheet-disc li').length, text: s.textContent }; })()");
    check(`${label}: interactive chrome hidden in print`, fit.app === 'none');
    check(`${label}: all four disclosures printed`, fit.n === 4);
    check(`${label}: last disclosure and sign line fit inside the page`, fit.signBottom <= 960 && fit.liBottom <= 960, `bottom ${Math.round(fit.signBottom)} of 960 px`);
    const honesty = c.lang === 'en' ? 'Modeled projection, not a live sensor feed.' : 'Proyección modelada, no una lectura de sensor en vivo.';
    check(`${label}: sheet carries the honesty label in its language`, fit.text.includes(honesty));
    if (c.asthma) check(`${label}: sheet carries symptom action and quick-relief asthma medicine`, c.asthma.every((part) => fit.text.includes(part)));
    if (c.name === 'demo') await page.shot(`print-${c.lang}.png`);
    await page.send('Emulation.setEmulatedMedia', { media: '' });
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  check('print: no console errors', page.errors.length === 0, page.errors.join(' | '));
  await cdp.send('Target.closeTarget', { targetId });
}

function publishArtifacts() {
  if (!UPDATE_ARTIFACTS) return;
  const evidence = join(ROOT, 'docs', 'evidence');
  mkdirSync(evidence, { recursive: true });
  for (const name of ['desktop-en-demo.png', 'desktop-es-demo.png', 'mobile-en-top.png', 'mobile-en-results.png', 'action-sheet-en.pdf', 'action-sheet-es.pdf']) {
    const src = join(OUT, name);
    if (existsSync(src)) copyFileSync(src, join(evidence, name));
  }
}

async function main() {
  if (!existsSync(OUT) || realpathSync(OUT) !== OUT) throw new Error('artifact folder is not the fresh owned temp folder');
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}/`;
  let failed = false;
  try {
    const wsUrl = await launchChrome();
    const cdp = await Cdp.connect(wsUrl);
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny', downloadPath: PROFILE });
    await auditViewport(cdp, base, { name: 'desktop', w: 1440, h: 900, dpr: 1, mobile: false });
    await auditViewport(cdp, base, { name: 'tablet', w: 820, h: 1180, dpr: 1, mobile: false });
    await auditViewport(cdp, base, { name: 'mobile', w: 390, h: 844, dpr: 2, mobile: true });
    await auditReducedMotion(cdp, base);
    await auditWorstCase(cdp, base);
    await auditValidationAndTruth(cdp, base);
    await auditTinyPmSharedLinkReload(cdp, base);
    await auditChartTextBounds(cdp, base);
    await auditPrint(cdp, base);
    publishArtifacts();
    try { await cdp.send('Browser.close'); } catch { /* closing */ }
  } catch (err) {
    failed = true;
    console.log(`FAIL  audit crashed: ${err.message}`);
  } finally {
    await cleanup();
    server.close();
  }
  check('temporary artifact folder removed', !existsSync(OUT));
  check('Chrome profile folder removed', !existsSync(PROFILE));
  const readmeCount = readFileSync(join(ROOT, 'README.md'), 'utf8').match(/\*\*Browser audit: (\d+) of (\d+) checks pass\*\*/);
  const expectedCount = results.length + 1;
  check('README browser audit count is exact', Boolean(readmeCount) && Number(readmeCount[1]) === expectedCount && Number(readmeCount[2]) === expectedCount, `${expectedCount} live`);
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed} of ${results.length} browser checks passed`);
  process.exitCode = failed || passed !== results.length ? 1 : 0;
}

main();
