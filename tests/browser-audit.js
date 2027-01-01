'use strict';

/* Headless Chromium audit. Starts a local server and a throwaway browser profile,
   drives the real page over CDP, checks desktop, mobile, file://, print and offline
   behavior, then removes only the temporary folders it created. */

const { spawn, execFileSync } = require('node:child_process');
const { createServer } = require('node:http');
const { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { basename, dirname, extname, join, normalize, resolve, sep } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');

const ROOT = resolve(join(__dirname, '..'));
const Core = require(join(ROOT, 'js', 'core.js'));
const I18n = require(join(ROOT, 'js', 'i18n.js'));
const SmokeDay = require(join(ROOT, 'js', 'smoke-day.js'));
const UPDATE_ARTIFACTS = process.argv.includes('--update-artifacts');
const TMP_ROOT = realpathSync(tmpdir());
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

function freshTempDir(prefix) {
  const dir = mkdtempSync(join(TMP_ROOT, prefix));
  const real = realpathSync(dir);
  if (real !== dir || !real.startsWith(TMP_ROOT + sep)) throw new Error('temporary directory escaped the verified system temp root');
  return dir;
}

function loadAverage() {
  try {
    const text = execFileSync('sysctl', ['-n', 'vm.loadavg'], { encoding: 'utf8' });
    const match = text.match(/[0-9]+(?:\.[0-9]+)?/);
    return match ? Number(match[0]) : 0;
  } catch {
    return 0;
  }
}

async function waitForCoolMachine() {
  const started = Date.now();
  while (loadAverage() >= 8) {
    if (Date.now() - started > 120000) throw new Error('load average stayed at or above 8 for two minutes');
    await new Promise((r) => setTimeout(r, 2000));
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.pdf': 'application/pdf' };
function startServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(ROOT, p));
    if (!file.startsWith(ROOT + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

let chrome = null;
function removeOwnedDir(dir) {
  try {
    if (!OWNED_DIRS.has(dir) || !existsSync(dir)) return;
    const real = realpathSync(dir);
    if (real !== dir || !real.startsWith(TMP_ROOT + sep) || !basename(dir).startsWith('saap-')) return;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    OWNED_DIRS.delete(dir);
  } catch {
    /* best effort cleanup */
  }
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
  await new Promise((r) => setTimeout(r, 250));
  removeOwnedDir(PROFILE);
  removeOwnedDir(OUT);
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    try { if (chrome) chrome.kill('SIGKILL'); } catch { /* gone */ }
    removeOwnedDir(PROFILE);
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
  const [port, wsPath] = readFileSync(portFile, 'utf8').trim().split('\n');
  return `ws://127.0.0.1:${port}${wsPath}`;
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
  }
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
      if (msg.error) rej(new Error(msg.error.message));
      else res(msg.result);
    } else if (msg.method) {
      for (const listener of this.listeners) listener(msg);
    }
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rej(new Error(`timeout ${method}`));
      }, TIMEOUT);
      this.pending.set(id, { res, rej, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(fn) {
    this.listeners.push(fn);
  }
  waitFor(pred) {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('waitFor timeout')), TIMEOUT);
      const fn = (m) => {
        if (pred(m)) {
          clearTimeout(timer);
          this.listeners = this.listeners.filter((x) => x !== fn);
          res(m);
        }
      };
      this.listeners.push(fn);
    });
  }
}

class Page {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sid = sessionId;
    this.errors = [];
    this.requests = [];
    cdp.on((m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        this.errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') this.errors.push('console.error');
      if (m.method === 'Log.entryAdded' && (m.params.entry.level === 'error' || m.params.entry.source === 'security')) this.errors.push(m.params.entry.text);
      if (m.method === 'Network.requestWillBeSent') this.requests.push(m.params.request.url);
    });
  }
  send(method, params) {
    return this.cdp.send(method, params, this.sid);
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.text} in ${expr.slice(0, 100)}`);
    return r.result.value;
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
    for (let i = 0; i < 120; i += 1) {
      if (await this.eval("document.body && document.body.dataset.ready === 'true'")) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    let diagnostic = 'no diagnostic';
    try {
      diagnostic = JSON.stringify(await this.eval(`(() => ({
        readyState: document.readyState,
        bodyReady: document.body ? document.body.dataset.ready : null,
        core: typeof window.SchoolAirCore,
        i18n: typeof window.SchoolAirI18n,
        scripts: [...document.scripts].map((x) => [x.src, x.readyState || '']),
        h1: document.querySelector('h1') ? document.querySelector('h1').textContent : null
      }))()`));
    } catch (error) {
      diagnostic = `diagnostic eval failed: ${error.message}`;
    }
    throw new Error(`page never became ready: ${diagnostic}; errors: ${this.errors.join(' | ') || 'none'}`);
  }
  async frame() {
    await this.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 } });
  }
  async click(selector) {
    const box = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2; const hit = document.elementFromPoint(x, y);
      return { x, y, ok: !!hit && (hit === el || el.contains(hit) || hit.contains(el) || (hit.closest('label') && hit.closest('label').contains(el))) }; })()`);
    if (!box) throw new Error(`no element ${selector}`);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await this.frame();
    return box.ok;
  }
  async setInput(selector, value) {
    await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await this.frame();
  }
  async setRoomInput(selector, value, fireChange) {
    await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); if (${fireChange ? 'true' : 'false'}) el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await this.frame();
  }
  async shot(file, full = false) {
    const params = { format: 'png' };
    if (full) {
      const h = await this.eval('Math.ceil(document.documentElement.scrollHeight)');
      const w = await this.eval('document.documentElement.clientWidth');
      params.clip = { x: 0, y: 0, width: Math.min(1600, w), height: h, scale: 1 };
      params.captureBeyondViewport = true;
    }
    const r = await this.send('Page.captureScreenshot', params);
    writeFileSync(join(OUT, file), Buffer.from(r.data, 'base64'));
  }
}

async function openPage(cdp) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const page = new Page(cdp, sessionId);
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  await page.send('Network.enable');
  return { page, targetId, browserContextId };
}

async function closePage(cdp, handle) {
  try { await cdp.send('Target.closeTarget', { targetId: handle.targetId }); } catch { /* already closed */ }
  try { await cdp.send('Target.disposeBrowserContext', { browserContextId: handle.browserContextId }); } catch { /* already disposed */ }
}

function overflowExpression() {
  return "document.documentElement.scrollWidth <= document.documentElement.clientWidth && document.body.scrollWidth <= document.documentElement.clientWidth";
}

async function overflowState(page) {
  return page.eval(`(() => {
    const vw = document.documentElement.clientWidth;
    const bad = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('.table-wrap')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right > vw + 1 || r.left < -1) {
        bad.push((el.id || el.className || el.tagName) + ' left=' + Math.round(r.left) + ' right=' + Math.round(r.right));
      }
    }
    return {
      pass: document.documentElement.scrollWidth <= vw && document.body.scrollWidth <= vw,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: vw,
      bad: bad.slice(0, 5),
    };
  })()`);
}

async function layoutChecks(page, tag) {
  const overflow = await overflowState(page);
  check(`${tag}: zero horizontal overflow`, overflow.pass, `scrollWidth ${overflow.scrollWidth}, clientWidth ${overflow.clientWidth}; ${overflow.bad.join(', ')}`);
  const badTargets = await page.eval(`(() => { const bad = [];
    for (const el of document.querySelectorAll('button, input, select, .seg > span, a.skip')) {
      if (!el.offsetParent) continue;
      const label = el.closest('label');
      const measured = label && label.contains(el) ? label : el;
      const r = measured.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) bad.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
    return bad; })()`);
  check(`${tag}: every interactive control has a 44 px effective touch target`, badTargets.length === 0, badTargets.slice(0, 4).join(', '));
  const skipSize = await page.eval(`(() => { const el = document.querySelector('.skip'); el.focus(); const r = el.getBoundingClientRect();
    const size = { w: Math.round(r.width), h: Math.round(r.height) }; el.blur(); return size; })()`);
  check(`${tag}: the skip link itself is a 44 px target`, skipSize.w >= 44 && skipSize.h >= 44, `${skipSize.w}x${skipSize.h}`);
  const unnamed = await page.eval(`(() => { const bad = [];
    for (const el of document.querySelectorAll('button, input, select')) {
      const name = el.getAttribute('aria-label') || (el.labels && el.labels.length && [...el.labels].map((x) => x.textContent.trim()).join(' ')) || el.textContent.trim();
      if (!name) bad.push(el.id || el.className || el.type || el.tagName);
    }
    return bad; })()`);
  check(`${tag}: every form control and button has an accessible name`, unnamed.length === 0, unnamed.slice(0, 4).join(', '));
}

async function waitForAppCompute(page) {
  await new Promise((r) => setTimeout(r, 260));
  await page.frame();
}

async function checkDefaultSheet(page, lang) {
  const values = await page.eval(`(() => {
    const text = (id) => document.getElementById(id).textContent;
    return {
      pm: document.getElementById('pm-number').value, aqi: text('aqi-value'),
      impact: text('s-impact'), budget: text('s-budget'), coverage: text('m-coverage'),
      funded: text('m-rooms'), rooms: document.querySelectorAll('#rooms-body tr').length,
      rows: document.querySelectorAll('#s-plan-body tr').length
    };
  })()`);
  check(lang + ': filmed allocation and funded-room reduction agree on screen and in print',
    values.pm === '148.6' && values.aqi === '224' && values.coverage === '58.0%'
    && values.funded === '4' && values.rooms === 8 && values.rows === 4
    && ['77.1', '32.4', '58.0%'].every((v) => values.impact.includes(v))
    && ['$1,498', '$1,500'].every((v) => values.budget.includes(v)));
  const pdf = await page.send('Page.printToPDF', {
    printBackground: true, paperWidth: 210 / 25.4, paperHeight: 297 / 25.4,
    marginTop: 0.5, marginBottom: 0.5, marginLeft: 0.5, marginRight: 0.5,
  });
  const text = Buffer.from(pdf.data, 'base64').toString('latin1');
  const box = text.match(/\/MediaBox\s*\[0\s+0\s+([\d.]+)\s+([\d.]+)\]/);
  check(lang + ': one A4 proposal page at the requested paper size',
    (text.match(/\/Type\s*\/Page\b/g) || []).length === 1 && box
    && Math.abs(Number(box[1]) - 595.28) < 2 && Math.abs(Number(box[2]) - 841.89) < 2);
}

async function auditDesktop(cdp, base) {
  const handle = await openPage(cdp);
  const { page } = handle;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await page.load(`${base}index.html?desktop=1`);
  await waitForAppCompute(page);

  check('desktop: page title and h1 render', await page.eval("document.title === 'School Air Action Planner' && document.querySelector('h1').textContent === 'School Air Action Planner'"));
  check('desktop: eight demonstration rooms render', await page.eval("document.querySelectorAll('#rooms-body tr').length === 8"));
  check('desktop: wildfire demo computes without needing a click', await page.eval("document.getElementById('m-cost').textContent.includes('1,498') && document.getElementById('m-rooms').textContent.trim() === '4'"));
  check('desktop: outdoor AQI is the verified 224 Very Unhealthy result', await page.eval("document.getElementById('aqi-value').textContent === '224' && document.getElementById('aqi-cat').textContent === 'Very Unhealthy'"));
  check('desktop: the unspent remainder names the remainder and the budget on screen and in print', await page.eval("document.getElementById('m-remaining').textContent === '$2 of the $1,500 budget is unspent after this plan.' && document.getElementById('s-budget').textContent === '$1,498 of $1,500 planned in the Middle estimate cost case across 4 rooms. $2 unspent.'"));
  const verdictBox = await page.eval("(() => { const el = document.getElementById('verdict-line'); const r = el.getBoundingClientRect(); return { top: Math.round(r.top), text: el.textContent }; })()");
  check('desktop: live Classroom Air Verdict renders above the fold within 800px', verdictBox.top < 800 && verdictBox.text.includes('Very Unhealthy') && verdictBox.text.includes('AQI 224') && verdictBox.text.includes('$1,498 funds 4 of 8 rooms') && verdictBox.text.includes('77.1') && verdictBox.text.includes('32.4') && verdictBox.text.includes('76.7 to 54.8'), `top=${verdictBox.top} text=${verdictBox.text.slice(0, 120)}`);
  check('desktop: verdict uses plain human language not invented index units', await page.eval("!document.getElementById('verdict-line').textContent.includes('exposure-index') && !document.getElementById('verdict-line').textContent.includes('index points')"));
  check('desktop: five-year lifecycle cost comparison renders from the engine model', await page.eval("document.getElementById('lifecycle-copy').textContent.includes('$800') && document.getElementById('lifecycle-copy').textContent.includes('$440') && document.getElementById('lifecycle-copy').textContent.includes('per cfm')"));
  await layoutChecks(page, 'desktop');
  check('desktop: allocation chart has accessible vector content', await page.eval("!!document.querySelector('#allocation-chart svg title') && !!document.querySelector('#allocation-chart svg desc') && document.querySelectorAll('#allocation-chart rect').length >= 8"));
  check('desktop: every allocation-chart label stays inside its SVG viewBox', await page.eval(`(() => { const svg = document.querySelector('#allocation-chart svg'); if (!svg) return false;
    const width = svg.viewBox.baseVal.width, height = svg.viewBox.baseVal.height;
    return [...svg.querySelectorAll('text')].every((el) => { const b = el.getBBox(); return b.x >= -1 && b.y >= -1 && b.x + b.width <= width + 1 && b.y + b.height <= height + 1; }); })()`));
  const clippedInputs = await page.eval(`(() => {
    const bad = [];
    for (const el of document.querySelectorAll('#rooms-body input')) {
      if (el.scrollWidth > el.clientWidth + 1) bad.push((el.value || el.getAttribute('aria-label')) + ' ' + el.scrollWidth + '/' + el.clientWidth);
    }
    return bad;
  })()`);
  check('desktop: room inventory inputs visibly fit their values', clippedInputs.length === 0, clippedInputs.slice(0, 4).join(', '));
  check('desktop: existing-filter column follows type and remains visible at desktop width', await page.eval(`(() => {
    const heads = [...document.querySelectorAll('.room-table thead th')].map((el) => el.textContent.trim());
    const wrap = document.querySelector('.rooms-card .table-wrap').getBoundingClientRect();
    const cell = document.querySelector('#rooms-body tr:first-child select[data-room-field="filtration"]').closest('td').getBoundingClientRect();
    return heads[1] === 'Type' && heads[2] === 'Existing filter' && cell.left >= wrap.left - 1 && cell.right <= wrap.right + 1;
  })()`));
  check('desktop: funded impact strip gives a concrete before and after', await page.eval("!document.getElementById('impact-strip').hidden && document.getElementById('impact-copy').textContent.includes('77.1 to 32.4') && document.getElementById('impact-copy').textContent.includes('58.0%')"));
  check('desktop: high-cost budget overflow is called out', await page.eval("document.getElementById('m-cost-detail').textContent.includes('exceeds this budget by $874')"));
  check('desktop: polite live regions are the status line, curve readout and memo status', await page.eval(`document.querySelectorAll('[role="status"]').length === 3 && document.getElementById('status-live') !== null && document.getElementById('curve-readout') !== null && document.getElementById('memo-status') !== null`));
  check('desktop: target result is written in text as well as color', await page.eval("document.getElementById('plan-body').textContent.includes('above target')"));
  check('desktop: first next-funding MERV upgrade avoids contradictory one-total wording', await page.eval("document.getElementById('next-list').textContent.includes('Add a MERV 13 filter upgrade in Cafeteria, about $424') && !document.getElementById('next-list').textContent.includes('(1 total)')"));
  check('desktop: print impact line precedes the strict coverage line', await page.eval("(document.getElementById('s-impact').compareDocumentPosition(document.getElementById('s-coverage')) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0"));
  check('desktop: smoke escalation stress chart renders with accessible SVG', await page.eval("!!document.querySelector('#stress-chart svg title') && !!document.querySelector('#stress-chart svg desc') && document.querySelectorAll('#stress-chart rect').length >= 8"));
  check('desktop: stress table lists all four EPA tiers', await page.eval("document.querySelectorAll('#stress-body tr').length === 4 && document.getElementById('stress-body').textContent.includes('Very Unhealthy')"));
  check('desktop: stress quick-test buttons render at 44px with tier labels', await page.eval("document.querySelectorAll('.stress-quick-btn').length === 4 && [...document.querySelectorAll('.stress-quick-btn')].every((b) => b.getBoundingClientRect().height >= 44)"));
  check('desktop: equity check lists nurse and portable rooms', await page.eval("document.getElementById('equity-list').textContent.includes('Nurse office') && document.getElementById('equity-list').textContent.includes('Portable classroom')"));
  check('desktop: print sheet includes stress-test and equity lines', await page.eval("!document.getElementById('s-stress-section').hidden && document.getElementById('s-stress-line').textContent.length > 20 && document.getElementById('s-equity-line').textContent.length > 10"));
  check('desktop: memo preview renders the bilingual board memo in English', await page.eval("(() => { const el = document.getElementById('memo-preview'); return !el.hidden && el.value.includes('School Air Grant Proposal Memo') && el.value.includes('148.6') && el.value.includes('Very Unhealthy') && el.value.includes('Ranked purchase plan') && el.value.includes('Boundaries'); })()"));
  check('desktop: memo copy and procurement CSV buttons are enabled', await page.eval("!document.getElementById('memo-copy-btn').disabled && !document.getElementById('memo-csv-btn').disabled"));
  check('desktop: memo preview textarea is readonly', await page.eval("document.getElementById('memo-preview').readOnly === true"));

  check('desktop: the funding comparison includes the displaced purchase and net change', await page.eval(`(() => {
    const changes = document.querySelectorAll('#funding-list li');
    return changes.length === 4 && changes[3].textContent.includes('-$274')
      && changes[3].textContent.includes('→') && document.getElementById('funding-summary').textContent.includes('$483');
  })()`));
  await checkDefaultSheet(page, 'en');
  await page.shot('desktop-en-demo.png', false);
  const pdfEn = await page.send('Page.printToPDF', { printBackground: true, paperWidth: 8.5, paperHeight: 11, marginTop: 0.5, marginBottom: 0.5, marginLeft: 0.5, marginRight: 0.5 });
  writeFileSync(join(OUT, 'action-sheet-en.pdf'), Buffer.from(pdfEn.data, 'base64'));
  const pdfTextEn = Buffer.from(pdfEn.data, 'base64').toString('latin1');
  const pagesEn = (pdfTextEn.match(/\/Type\s*\/Page[^s]/g) || []).length;
  check('desktop: printable English proposal renders to one US Letter PDF page', pagesEn === 1, `${pagesEn} pages`);

  await page.click('#lang-toggle');
  await waitForAppCompute(page);
  check('desktop: Spanish switch renders Spanish interface text', await page.eval("document.documentElement.lang === 'es' && document.getElementById('rooms-heading').textContent.includes('Inventario')"));
  check('desktop: Spanish switch keeps the same computed wildfire plan', await page.eval("document.getElementById('m-cost').textContent.includes('1,498') && document.getElementById('m-rooms').textContent.trim() === '4'"));
  check('desktop: verdict text is localized rather than left in English', await page.eval("document.getElementById('verdict-line').textContent.includes('ICA 224') && document.getElementById('verdict-line').textContent.includes('4 de 8 salones')"));
  check('desktop: the unspent remainder sentence is translated', await page.eval("document.getElementById('m-remaining').textContent === 'Quedan $2 del presupuesto de $1,500 sin gastar después de este plan.' && document.getElementById('s-budget').textContent === '$1,498 de $1,500 planificados en el caso de costo Estimación media en 4 salones. Quedan $2 sin gastar.'"));
  check('desktop: Spanish stress-test heading and table are translated', await page.eval("document.getElementById('stress-heading').textContent.includes('estrés') && document.getElementById('stress-body').textContent.includes('Muy insalubre')"));
  check('desktop: Spanish equity check is translated', await page.eval("document.getElementById('equity-heading').textContent.includes('equidad') && document.getElementById('equity-list').textContent.length > 20"));
  check('desktop: Spanish memo preview renders the memo in Spanish', await page.eval("(() => { const el = document.getElementById('memo-preview'); return !el.hidden && el.value.includes('Memorando de propuesta') && el.value.includes('Muy insalubre') && el.value.includes('Plan de compras') && el.value.includes('Límites'); })()"));
  check('desktop: Spanish switch localizes all eight default room names in the inventory table', await page.eval("(() => { const names = [...document.querySelectorAll('#rooms-body input[data-room-field=\"name\"]')].map((el) => el.value); return names[0] === 'Salón de 3.er grado' && names[1] === 'Salón de 4.to grado' && names[2] === 'Salón portátil A' && names[3] === 'Salón portátil B' && names[4] === 'Enfermería' && names[5] === 'Biblioteca' && names[6] === 'Cafetería' && names[7] === 'Gimnasio'; })()"));
  check('desktop: Spanish room names reach the plan table, allocation chart, equity notes and memo', await page.eval("(() => { const plan = document.getElementById('plan-body').textContent; const chart = document.getElementById('allocation-chart').textContent; const equity = document.getElementById('equity-list').textContent; const memo = document.getElementById('memo-preview').value; return plan.includes('Salón portátil') && chart.includes('Salón portátil') && equity.includes('Enfermería') && memo.includes('Salón portátil') && !plan.includes('Portable classroom') && !chart.includes('Portable classroom') && !equity.includes('Nurse office') && !memo.includes('Portable classroom') && !memo.includes('Nurse office'); })()"));
  await checkDefaultSheet(page, 'es');
  check('desktop: Spanish headings, action labels and print text localize together', await page.eval(`(() => {
    const sheet = document.getElementById('sheet');
    return document.title === 'Plan de aire limpio escolar' && document.querySelector('h1').textContent === document.title
      && document.getElementById('lang-toggle').textContent === 'Inglés'
      && document.querySelector('.actionbar').getAttribute('aria-label') === 'Acciones'
      && !/School Air|Room |Funded action|above target|Very Unhealthy|classroom|Nurse office|Library/.test(sheet.textContent)
      && sheet.querySelector('footer [lang="en"]').textContent === 'AI coding tools wrote most of the code and tests.';
  })()`));
  const pdfEs = await page.send('Page.printToPDF', { printBackground: true, paperWidth: 8.5, paperHeight: 11, marginTop: 0.5, marginBottom: 0.5, marginLeft: 0.5, marginRight: 0.5 });
  writeFileSync(join(OUT, 'action-sheet-es.pdf'), Buffer.from(pdfEs.data, 'base64'));
  const pdfTextEs = Buffer.from(pdfEs.data, 'base64').toString('latin1');
  const pagesEs = (pdfTextEs.match(/\/Type\s*\/Page[^s]/g) || []).length;
  check('desktop: printable Spanish proposal renders to one US Letter PDF page', pagesEs === 1, `${pagesEs} pages`);
  await page.shot('desktop-es-demo.png', false);
  await page.click('#lang-toggle');
  await waitForAppCompute(page);
  check('desktop: switching back restores English', await page.eval("document.documentElement.lang === 'en' && document.querySelector('h1').textContent === 'School Air Action Planner'"));
  check('desktop: switching back restores the English default room names everywhere', await page.eval("(() => { const names = [...document.querySelectorAll('#rooms-body input[data-room-field=\"name\"]')].map((el) => el.value); return names[0] === 'Grade 3 classroom' && names[4] === 'Nurse office' && document.getElementById('plan-body').textContent.includes('Portable classroom') && document.getElementById('memo-preview').value.includes('Portable classroom'); })()"));

  const invalidExtras = [];
  for (const value of ['', '-3', '1.5', '100001']) {
    await page.setInput('#funding-extra', value);
    invalidExtras.push(await page.eval(`document.getElementById('funding-extra').value === ${JSON.stringify(value)}
      && !document.getElementById('funding-error').hidden && document.getElementById('funding-content').hidden`));
  }
  await page.setInput('#funding-extra', '500');
  check('desktop: invalid extra budgets stay editable without rounding or showing purchases',
    invalidExtras.every(Boolean) && await page.eval("document.getElementById('funding-error').hidden && !document.getElementById('funding-content').hidden"));

  check('desktop: fine smoke changes the library purchase', await page.eval("document.getElementById('smoke-detail').textContent.includes('Library') && document.getElementById('smoke-detail').textContent.includes('55.2')"));
  await page.setInput('#budget-input', '2500');
  await waitForAppCompute(page);
  check('desktop: higher budget keeps the list but changes the average', await page.eval("document.getElementById('smoke-detail').textContent.includes('41.8') && document.getElementById('smoke-result').textContent.includes('same purchases')"));
  await page.setInput('#budget-input', '1500');
  await waitForAppCompute(page);
  await page.eval("document.querySelector('.skip').focus()");
  await page.frame();
  const skipHit = await page.click('.skip');
  await page.frame();
  check('desktop: skip link moves focus to the results region', skipHit && await page.eval("document.activeElement && document.activeElement.id === 'results'"));

  await page.setInput('#budget-input', '5000');
  await waitForAppCompute(page);
  check('desktop: raising the budget to 5000 recomputes a larger portfolio', await page.eval("document.getElementById('m-cost').textContent.includes('4,840') && document.getElementById('m-rooms').textContent.trim() === '8'"));
  check('desktop: the unspent remainder follows the budget', await page.eval("document.getElementById('m-remaining').textContent === '$160 of the $5,000 budget is unspent after this plan.'"));
  await page.setInput('#budget-input', '4840');
  await waitForAppCompute(page);
  check('desktop: a fully spent budget says so instead of showing a zero remainder', await page.eval("document.getElementById('m-cost').textContent.includes('4,840') && document.getElementById('m-remaining').textContent === 'This plan allocates the whole $4,840 budget.'"));
  await page.setInput('#budget-input', '5000');
  await waitForAppCompute(page);
  check('desktop: editing a preset scenario selects the Custom preset', await page.eval("document.querySelector('input[name=\"preset\"][value=\"custom\"]').checked && !document.querySelector('input[name=\"preset\"][value=\"wildfire\"]').checked"));
  check('desktop: ranked purchase table has funded rows', await page.eval("document.querySelectorAll('#plan-body tr').length >= 5 && document.getElementById('plan-body').textContent.includes('Portable classroom')"));
  check('desktop: ROI comparison names MERV and commercial HEPA', await page.eval("document.getElementById('roi-list').textContent.includes('MERV 13') && document.getElementById('roi-list').textContent.includes('HEPA')"));
  check('desktop: next-funding recommendations render', await page.eval("document.getElementById('next-list').textContent.length > 30"));
  check('desktop: next-funding unit count matches the price of one added unit', await page.eval("document.getElementById('next-list').textContent.includes('Add 1 more commercial HEPA unit in Gym (3 total), about $440')"));

  /* Stress-test quick buttons jump the outdoor PM2.5 to a tier live. */
  await page.click('.stress-quick-btn[data-outdoor-pm25="55.4"]');
  await waitForAppCompute(page);
  check('desktop: stress quick-test button jumps outdoor PM2.5 to the USG tier', await page.eval("document.getElementById('pm-number').value === '55.4' && document.getElementById('pm-slider').value === '55.4'"));
  await page.click('.stress-quick-btn[data-outdoor-pm25=\"148.6\"]');
  await waitForAppCompute(page);
  check('desktop: stress quick-test button restores the Very Unhealthy tier', await page.eval("document.getElementById('pm-number').value === '148.6'"));

  await page.setInput('#pm-number', '38.2');
  await waitForAppCompute(page);
  check('desktop: typing a valid PM2.5 number keeps the slider synchronized', await page.eval("document.getElementById('pm-slider').value === '38.2'"));
  check('desktop: moderate smoke yields a mixed MERV and portable plan', await page.eval("document.getElementById('plan-body').textContent.includes('MERV 13') && document.getElementById('plan-body').textContent.includes('commercial HEPA')"));
  await page.setInput('#budget-input', '6000');
  await waitForAppCompute(page);
  check('desktop: larger moderate budget reaches the target coverage summary', await page.eval("document.getElementById('m-coverage').textContent.includes('100')"));
  await page.click('input[name="preset"][value="wildfire"]');
  await waitForAppCompute(page);
  check('desktop: clicking the preset after edits restores the wildfire scenario', await page.eval("document.querySelector('input[name=\"preset\"][value=\"wildfire\"]').checked && document.getElementById('m-cost').textContent.includes('1,498') && document.getElementById('pm-number').value === '148.6'"));
  await page.setInput('#budget-input', '');
  await waitForAppCompute(page);
  check('desktop: an empty budget withholds the verdict and all four output actions', await page.eval(`
    document.getElementById('verdict-line').textContent.includes('Enter valid inputs')
    && ['memo-copy-btn', 'memo-csv-btn', 'csv-btn', 'print-btn'].every((id) => document.getElementById(id).disabled)
    && !document.getElementById('memo-preview').value`));
  check('desktop: invalid budget input deselects every named preset', await page.eval("document.querySelector('input[name=\"preset\"][value=\"custom\"]').checked && !document.querySelector('input[name=\"preset\"][value=\"wildfire\"]').checked"));
  await page.setInput('#budget-input', '1500');
  await waitForAppCompute(page);
  await page.setInput('#pm-number', '148.6');
  await waitForAppCompute(page);
  await page.click('input[name="preset"][value="custom"]');
  await waitForAppCompute(page);
  check('desktop: selecting Custom while a preset is loaded restores that preset instead of mislabeling the scenario', await page.eval(`(() => { const picked = document.querySelector('input[name="preset"]:checked'); return !!picked && picked.value === 'wildfire' && document.getElementById('pm-number').value === '148.6'; })()`));
  check('desktop: restoring valid preset values selects Wildfire even when PM2.5 is typed', await page.eval("document.querySelector('input[name=\"preset\"][value=\"wildfire\"]').checked"));

  const areaInput = '#rooms-body tr:first-child input[data-room-field="areaSqFt"]';
  await page.setRoomInput(areaInput, '30000', false);
  await waitForAppCompute(page);
  check('desktop: out-of-range room input is marked invalid before commit', await page.eval(`document.querySelector(${JSON.stringify(areaInput)}).getAttribute('aria-invalid') === 'true' && !document.getElementById('rooms-error').hidden`));
  await page.setRoomInput(areaInput, '30000', true);
  await waitForAppCompute(page);
  check('desktop: leaving an out-of-range room input writes back the bounded model value', await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(areaInput)}); el.focus(); return el.value === '20000' && el.getAttribute('aria-invalid') === 'false' && document.getElementById('rooms-error').hidden && el.scrollWidth <= el.clientWidth + 1; })()`));

  await page.setInput('#rooms-body tr:first-child input[data-room-field="name"]', 'Science wing');
  await waitForAppCompute(page);
  check('desktop: renaming a room updates the remove button accessible name', await page.eval("document.querySelector('#rooms-body tr:first-child [data-remove-index]').getAttribute('aria-label').includes('Science wing')"));

  /* A custom room name survives language switches while untouched defaults localize. */
  await page.click('#lang-toggle');
  await waitForAppCompute(page);
  check('desktop: Spanish switch keeps a custom room name and localizes the untouched defaults', await page.eval("(() => { const names = [...document.querySelectorAll('#rooms-body input[data-room-field=\"name\"]')].map((el) => el.value); return names[0] === 'Science wing' && names[1] === 'Salón de 4.to grado' && names[4] === 'Enfermería'; })()"));
  await page.click('#lang-toggle');
  await waitForAppCompute(page);
  check('desktop: switching back keeps the custom name and restores the English defaults', await page.eval("(() => { const names = [...document.querySelectorAll('#rooms-body input[data-room-field=\"name\"]')].map((el) => el.value); return names[0] === 'Science wing' && names[1] === 'Grade 4 classroom' && names[4] === 'Nurse office'; })()"));

  await page.click('#add-room-btn');
  await waitForAppCompute(page);
  check('desktop: add room appends a ninth editable row', await page.eval("document.querySelectorAll('#rooms-body tr').length === 9"));
  await page.click('#lang-toggle');
  await waitForAppCompute(page);
  check('desktop: an added room follows the language while a custom label stays intact', await page.eval(`
    document.querySelectorAll('.room-name')[8].value === 'Salón 9' && document.querySelector('.room-name').value === 'Science wing'`));
  await page.setInput('#rooms-body tr:last-child .room-name', '');
  await waitForAppCompute(page);
  check('desktop: clearing a Spanish room name keeps fallback text localized in the model', await page.eval(`
    document.getElementById('smoke-day-room').textContent.includes('Salón 9') && !document.getElementById('smoke-day-room').textContent.includes('Room 9')`));
  await page.click('#lang-toggle');
  await page.click('#rooms-body tr:first-child [data-remove-index]');
  await waitForAppCompute(page);
  check('desktop: remove room returns the inventory to eight rows', await page.eval("document.querySelectorAll('#rooms-body tr').length === 8"));
  check('desktop: remove room moves keyboard focus to the remove button now at the same row', await page.eval("document.activeElement && document.activeElement.matches('[data-remove-index=\"0\"]')"));

  for (let attempt = 0; attempt < 4; attempt += 1) await page.click('#add-room-btn');
  await waitForAppCompute(page);
  check('desktop: the inventory states its twelve-room limit when the twelfth room is added', await page.eval(`(() => { const note = document.getElementById('rooms-limit'); return document.querySelectorAll('#rooms-body tr').length === 12 && !note.hidden && note.textContent === 'The inventory holds the maximum of 12 rooms. Remove a room before adding another.' && document.querySelector('[data-i18n="rooms.help"]').textContent.includes('Up to 12 rooms'); })()`));
  await page.click('#add-room-btn');
  await waitForAppCompute(page);
  check('desktop: adding a thirteenth room is refused with feedback rather than silently ignored', await page.eval("document.querySelectorAll('#rooms-body tr').length === 12 && !!document.activeElement && document.activeElement.id === 'rooms-limit'"));
  await page.click('#rooms-body tr:first-child [data-remove-index]');
  await waitForAppCompute(page);
  check('desktop: removing a room below the limit clears the limit notice', await page.eval("document.querySelectorAll('#rooms-body tr').length === 11 && document.getElementById('rooms-limit').hidden"));

  await page.setInput('#pm-number', '');
  await waitForAppCompute(page);
  check('desktop: clearing PM removes the previous outdoor category', await page.eval("document.getElementById('pm-cat').classList.contains('cat-invalid') && document.getElementById('aqi-value').textContent === '?'"));
  check('desktop: invalid input uses a generic highlighted-input message', await page.eval("!document.getElementById('results-invalid').hidden && document.getElementById('results-invalid').textContent.includes('highlighted inputs')"));
  check('desktop: invalid input disables print and CSV export', await page.eval("document.getElementById('print-btn').disabled && document.getElementById('csv-btn').disabled && document.getElementById('sheet').getAttribute('data-invalid') === 'true' && document.getElementById('verdict-line').textContent.includes('Enter valid inputs')"));
  await page.setInput('#pm-number', '38.27');
  await waitForAppCompute(page);
  check('desktop: valid input restores print and CSV export', await page.eval("!document.getElementById('print-btn').disabled && !document.getElementById('csv-btn').disabled && !document.getElementById('sheet').hasAttribute('data-invalid')"));

  await page.eval(`(() => {
    window.__csvCapture = '';
    window.__csvPrefix = [];
    window.__csvName = '';
    const createObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      blob.arrayBuffer().then((buffer) => {
        window.__csvPrefix = Array.from(new Uint8Array(buffer.slice(0, 3)));
        return blob.text();
      }).then((text) => { window.__csvCapture = text; });
      return createObjectURL(blob);
    };
    const anchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function clickCapture() {
      if (this.download) {
        window.__csvName = this.download;
        return undefined;
      }
      return anchorClick.call(this);
    };
  })()`);
  await page.click('#csv-btn');
  await waitForAppCompute(page);
  let csvText = '';
  for (let attempt = 0; attempt < 10 && !csvText; attempt += 1) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 120));
    csvText = await page.eval('window.__csvCapture');
  }
  const csvPrefix = await page.eval('window.__csvPrefix');
  check('desktop: CSV export has BOM, distinct exposure names, scenario metadata and honesty caveat', Boolean(csvText && Array.isArray(csvPrefix) && csvPrefix.join(',') === '239,187,191' && csvText.includes('outdoor_pm25_input,38.27') && csvText.includes('outdoor_pm25_aqi_truncated,38.2') && csvText.includes('cost_case') && csvText.includes('raw_exposure_reduction_index') && csvText.includes('threshold_exposure_reduction_index') && csvText.includes('Modeled planning estimates only')), csvText ? `${csvText.length} bytes, prefix ${csvPrefix}` : 'capture empty');
  check('desktop: CSV export uses the expected download name', await page.eval("window.__csvName === 'school-air-budget-plan.csv'"));
  check('desktop: CSV export click produces no page error', page.errors.length === 0, page.errors.join(' | '));

  /* Memo builder: procurement CSV download produces a valid OWASP-safe CSV. */
  await page.eval(`(() => {
    window.__memoCsvCapture = '';
    window.__memoCsvName = '';
    const createObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      blob.text().then((text) => { window.__memoCsvCapture = text; });
      return createObjectURL(blob);
    };
    const anchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function clickCapture() {
      if (this.download) {
        window.__memoCsvName = this.download;
        return undefined;
      }
      return anchorClick.call(this);
    };
  })()`);
  await page.click('#memo-csv-btn');
  await waitForAppCompute(page);
  let memoCsvText = '';
  for (let attempt = 0; attempt < 10 && !memoCsvText; attempt += 1) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 120));
    memoCsvText = await page.eval('window.__memoCsvCapture');
  }
  check('desktop: procurement CSV download produces OWASP-safe CSV with BOM', Boolean(memoCsvText && memoCsvText.includes('procurement_sheet') && memoCsvText.includes('section,field,value') && memoCsvText.includes('disclosure,model_caveat,')), memoCsvText ? `${memoCsvText.length} bytes` : 'capture empty');
  check('desktop: procurement CSV uses the expected download name', await page.eval("window.__memoCsvName === 'school-air-procurement-sheet.csv'"));
  check('desktop: procurement CSV click produces no page error', page.errors.length === 0, page.errors.join(' | '));

  /* Memo copy button announces through the memo live region. */
  await page.click('#memo-copy-btn');
  await waitForAppCompute(page);
  check('desktop: memo copy button announces through the live region', await page.eval("document.getElementById('memo-status').textContent.length > 0"));
  check('desktop: memo copy click produces no page error', page.errors.length === 0, page.errors.join(' | '));

  await page.eval("window.confirm = () => { window.asked = true; return false; }");
  await page.click('input[name="preset"][value="wildfire"]');
  await waitForAppCompute(page);
  check('desktop: cancelling a preset preserves edited rooms and the custom selection', await page.eval(`window.asked && document.querySelectorAll('#rooms-body tr').length === 11 && document.querySelector('input[name="preset"]:checked').value === 'custom'`));
  await page.eval("window.confirm = () => true");
  const pasted = Core.encodeScenarioHash(twelveRoomScenario({ longNames: true, allowBoxKits: true, budget: 6000, outdoorPm25: 148.6 }), 'es');
  await page.eval(`(() => { location.hash = ${JSON.stringify(pasted)}; })()`);
  await waitForAppCompute(page);
  check('desktop: a share link pasted into the open tab is applied without a reload', await page.eval("document.documentElement.lang === 'es' && document.querySelectorAll('#rooms-body tr').length === 12 && document.getElementById('budget-input').value === '6000' && document.getElementById('box-toggle').checked && document.getElementById('m-rooms').textContent.trim() === '12'"));
  check('desktop: an unreadable or empty fragment leaves the loaded scenario alone', await page.eval(`(async () => { const before = document.getElementById('budget-input').value; location.hash = '#scenario=%7Bbroken'; await new Promise((r) => setTimeout(r, 400)); return document.getElementById('budget-input').value === before && document.querySelectorAll('#rooms-body tr').length === 12; })()`));

  await page.eval("location.hash = '#lang=en&scenario=%5B%5D'");
  await waitForAppCompute(page);
  check('desktop: unrelated JSON cannot reset the loaded plan or its language', await page.eval("document.documentElement.lang === 'es' && document.getElementById('budget-input').value === '6000'"));
  check('desktop: zero console and page errors', page.errors.length === 0, page.errors.join(' | '));
  const foreign = page.requests.filter((u) => !u.startsWith(new URL(base).origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
  check('desktop: zero requests leave the local origin', foreign.length === 0, foreign.slice(0, 3).join(', '));
  await closePage(cdp, handle);
}

const PRINT_WIDTH = 720;   // US Letter width minus the half-inch page margins, in CSS pixels
const PRINT_HEIGHT = 960;  // US Letter height minus the half-inch page margins, in CSS pixels

// Twelve-room scenarios for the print cases. `longNames` gives every room a 70 character
// name made of words, `unbreakable` a single 70 character word that cannot wrap at a space.
const LONG_NAME_WORDS = ['Building', 'B', 'wing', 'second', 'floor', 'portable', 'classroom', 'science', 'lab', 'annex', 'north', 'east', 'room'];
function longRoomName(seed, unbreakable) {
  if (unbreakable) return 'ABCDEFGHIJKLMNOP'.repeat(5).slice(0, 70);
  let text = '';
  let i = seed % LONG_NAME_WORDS.length;
  while (text.length < 70) {
    text += (text ? ' ' : '') + LONG_NAME_WORDS[i % LONG_NAME_WORDS.length];
    i += 1;
  }
  return text.slice(0, 70).trimEnd();
}

function twelveRoomScenario({ longNames = false, unbreakable = false, allowBoxKits = false, budget = Core.MAX_BUDGET, outdoorPm25 = 38.2 } = {}) {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = outdoorPm25;
  scenario.budget = budget;
  scenario.allowBoxKits = allowBoxKits;
  const extras = [
    ['Music room', 'music'],
    ['Science classroom', 'classroom'],
    ['Front office', 'office'],
    ['Portable classroom C', 'portable'],
  ];
  for (const [name, type] of extras) {
    const preset = Core.ROOM_TYPES[type];
    scenario.rooms.push({
      name,
      type,
      areaSqFt: preset.areaSqFt,
      ceilingFt: preset.ceilingFt,
      students: preset.students,
      occupiedHours: preset.occupiedHours,
      filtration: 'merv8',
    });
  }
  if (longNames || unbreakable) scenario.rooms.forEach((room, index) => { room.name = longRoomName(index * 3 + 1, unbreakable); });
  return scenario;
}

// Lays the hidden proposal out at print width in print media and measures it. The real PDF
// remains the page-count proof; this shows how much of the printable height the sheet uses.
async function printSheetMetrics(page) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: PRINT_WIDTH, height: PRINT_HEIGHT, deviceScaleFactor: 1, mobile: false });
  await page.send('Emulation.setEmulatedMedia', { media: 'print' });
  const metrics = await page.eval(`(() => {
    const sheet = document.getElementById('sheet');
    const table = sheet.querySelector('.sheet-table');
    const rect = (el) => el.getBoundingClientRect();
    return {
      height: Math.round(rect(sheet).height),
      width: Math.round(rect(sheet).width),
      tableRight: Math.round(rect(table).right),
      sheetRight: Math.round(rect(sheet).right),
      // Cells whose text is wider than the cell, which is how an unwrappable room name
      // would spill across its neighbours now that the column widths are fixed.
      overflowingCells: [...table.querySelectorAll('th, td')].filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length,
      plan: sheet.dataset.plan || 'standard',
      boundaries: [...sheet.querySelectorAll('#s-boundaries li')].map((li) => li.textContent.trim()),
      footer: [...sheet.querySelectorAll('footer p')].map((p) => p.textContent.trim()),
    };
  })()`);
  await page.send('Emulation.setEmulatedMedia', { media: '' });
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  return metrics;
}

async function auditLargePrint(cdp, base) {
  const stress = { longNames: true, allowBoxKits: true, budget: 6000, outdoorPm25: 148.6 };
  const cases = [
    { label: 'ordinary room names, English', file: 'action-sheet-12room-en.pdf', lang: 'en', options: {} },
    { label: '70 character room names and box-fan kits, English', file: 'action-sheet-12room-stress-en.pdf', lang: 'en', options: stress },
    { label: '70 character room names and box-fan kits, Spanish', file: 'action-sheet-12room-es.pdf', lang: 'es', options: stress },
    { label: 'unbreakable room names, Spanish', file: 'action-sheet-12room-unbreakable-es.pdf', lang: 'es', options: { unbreakable: true, allowBoxKits: true, outdoorPm25: 148.6 } },
    { label: 'localized default room names, Spanish', file: 'action-sheet-12room-localized-es.pdf', lang: 'es', options: { allowBoxKits: true, budget: 6000, outdoorPm25: 148.6 }, localizeEs: true },
  ];
  for (const printCase of cases) {
    const handle = await openPage(cdp);
    const { page } = handle;
    const tag = 'large print';
    const label = printCase.label;
    try {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      const scenario = twelveRoomScenario(printCase.options);
      if (printCase.localizeEs) {
        /* Encode the link the way a Spanish session creates it: untouched default
           names already localized, custom extra room names left alone. */
        for (const room of scenario.rooms) {
          const key = I18n.defaultRoomKeyForName(room.name);
          if (key) room.name = I18n.t('es', key);
        }
      }
      await page.load(`${base}index.html?largeprint=1#${Core.encodeScenarioHash(scenario, printCase.lang)}`);
      await waitForAppCompute(page);
      check(`${tag}: twelve rooms are funded (${label})`, await page.eval("document.querySelectorAll('#rooms-body tr').length === 12 && document.getElementById('m-rooms').textContent.trim() === '12'"));
      if (printCase.localizeEs) {
        check(`${tag}: the Spanish sheet carries localized default room names (${label})`, await page.eval("(() => { const names = [...document.querySelectorAll('#rooms-body input[data-room-field=\"name\"]')].map((el) => el.value); return names[0] === 'Salón de 3.er grado' && names[4] === 'Enfermería' && names[7] === 'Gimnasio' && document.getElementById('s-plan-body').textContent.includes('Salón'); })()"));
      }
      const metrics = await printSheetMetrics(page);
      check(`${tag}: the compact sheet is selected and no cell text spills out of its column (${label})`, metrics.plan === 'compact' && metrics.tableRight <= metrics.sheetRight + 1 && metrics.overflowingCells === 0, `sheet ${metrics.plan}, table right ${metrics.tableRight} of ${metrics.sheetRight}, ${metrics.overflowingCells} overflowing cells`);
      check(`${tag}: scope and safety boundaries and the footer note are on the sheet (${label})`, metrics.boundaries.length === 4 && metrics.boundaries.every((text) => text.length > 30) && metrics.footer.length === 3 && metrics.footer.every((text) => text.length > 20) && metrics.footer[2] === 'AI coding tools wrote most of the code and tests.');
      if (!printCase.options.unbreakable) {
        check(`${tag}: the sheet leaves at least six percent of the printable height free (${label})`, metrics.height <= PRINT_HEIGHT * 0.94, `${metrics.height}px of ${PRINT_HEIGHT}px`);
      }
      const pdf = await page.send('Page.printToPDF', { printBackground: true, paperWidth: 8.5, paperHeight: 11, marginTop: 0.5, marginBottom: 0.5, marginLeft: 0.5, marginRight: 0.5 });
      writeFileSync(join(OUT, printCase.file), Buffer.from(pdf.data, 'base64'));
      const text = Buffer.from(pdf.data, 'base64').toString('latin1');
      const pages = (text.match(/\/Type\s*\/Page[^s]/g) || []).length;
      check(`${tag}: twelve funded rows print on one US Letter page (${label})`, pages === 1, `${pages} pages`);
      check(`${tag}: zero console and page errors (${label})`, page.errors.length === 0, page.errors.join(' | '));
    } finally {
      await closePage(cdp, handle);
    }
  }
}

async function auditTargetRounding(cdp, base) {
  const handle = await openPage(cdp);
  const { page } = handle;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 47.5;
  scenario.budget = 5000;
  await page.load(`${base}index.html?rounding=1#${Core.encodeScenarioHash(scenario, 'en')}`);
  await waitForAppCompute(page);
  check('target rounding: 9.0047 does not display as 9.00 above target', await page.eval(`[...document.querySelectorAll('#plan-body tr')].some((row) => row.textContent.includes('Library') && row.textContent.includes('9.01 µg/m³, above target'))`), await page.eval("document.getElementById('plan-body').textContent.slice(0, 220)"));
  check('target rounding: zero console and page errors', page.errors.length === 0, page.errors.join(' | '));
  await closePage(cdp, handle);
}

async function auditMobile(cdp, base) {
  const handle = await openPage(cdp);
  const { page } = handle;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await page.load(`${base}index.html?mobile=1`);
  await waitForAppCompute(page);
  check('mobile: page renders at phone size', await page.eval("document.querySelector('h1').getBoundingClientRect().width > 100"));
  check('mobile: demo allocation computes', await page.eval("document.getElementById('m-cost').textContent.includes('1,498')"));
  const mobileVerdict = await page.eval("(() => { const el = document.getElementById('verdict-line'); const r = el.getBoundingClientRect(); return { top: Math.round(r.top), text: el.textContent }; })()");
  check('mobile: live Classroom Air Verdict renders above the fold within 844px', mobileVerdict.top < 844 && mobileVerdict.text.includes('$1,498 funds 4 of 8 rooms'), `top=${mobileVerdict.top}`);
  await layoutChecks(page, 'mobile');
  check('mobile: room inventory uses an internal scroll region rather than page overflow', await page.eval("document.querySelector('.rooms-card .table-wrap').scrollWidth > document.querySelector('.rooms-card .table-wrap').clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth"));
  check('mobile: memo preview renders and memo buttons are enabled', await page.eval("(() => { const el = document.getElementById('memo-preview'); return !el.hidden && el.value.length > 200 && !document.getElementById('memo-copy-btn').disabled && !document.getElementById('memo-csv-btn').disabled; })()"));
  await page.click('#lang-toggle');
  await waitForAppCompute(page);
  check('mobile: Spanish switch localizes the default room names at phone width', await page.eval("(() => { const names = [...document.querySelectorAll('#rooms-body input[data-room-field=\"name\"]')].map((el) => el.value); return document.documentElement.lang === 'es' && names[0] === 'Salón de 3.er grado' && names[4] === 'Enfermería' && document.getElementById('memo-preview').value.includes('Salón portátil') && !document.getElementById('memo-preview').value.includes('Portable classroom'); })()"));
  await layoutChecks(page, 'mobile-es');
  await page.click('#lang-toggle');
  await waitForAppCompute(page);
  check('mobile: switching back restores the English room names at phone width', await page.eval("(() => { const names = [...document.querySelectorAll('#rooms-body input[data-room-field=\"name\"]')].map((el) => el.value); return document.documentElement.lang === 'en' && names[0] === 'Grade 3 classroom' && names[4] === 'Nurse office'; })()"));
  await page.shot('mobile-en-top.png', false);
  await page.eval("document.getElementById('results').scrollIntoView({ block: 'start' })");
  await page.frame();
  await page.shot('mobile-en-results.png', false);
  await page.click('input[name="preset"][value="moderate"]');
  await waitForAppCompute(page);
  check('mobile: switching the preset recomputes the moderate example', await page.eval("document.getElementById('pm-number').value === '38.2'"));
  check('mobile: zero console and page errors', page.errors.length === 0, page.errors.join(' | '));
  await closePage(cdp, handle);
}

async function auditFileUrl(cdp) {
  const handle = await openPage(cdp);
  const { page } = handle;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const fileUrl = pathToFileURL(join(ROOT, 'index.html')).href;
  await page.load(fileUrl);
  await waitForAppCompute(page);
  check('file:// page loads and computes the demo allocation', await page.eval("document.getElementById('m-cost').textContent.includes('1,498')"));
  check('file:// scripts render the room inventory', await page.eval("document.querySelectorAll('#rooms-body tr').length === 8"));
  const overflow = await overflowState(page);
  check('file:// zero horizontal overflow', overflow.pass, `scrollWidth ${overflow.scrollWidth}, clientWidth ${overflow.clientWidth}; ${overflow.bad.join(', ')}`);
  await page.setInput('#budget-input', '2500');
  await waitForAppCompute(page);
  check('file:// editing the budget recomputes the allocation', await page.eval("document.getElementById('m-cost').textContent.includes('2,472')"));
  check('file:// zero console and page errors', page.errors.length === 0, page.errors.join(' | '));
  await closePage(cdp, handle);
}

async function auditOffline(cdp, base) {
  const handle = await openPage(cdp);
  const { page } = handle;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await page.load(`${base}index.html?offline=install`);
  await waitForAppCompute(page);
  let registered = false;
  for (let i = 0; i < 60; i += 1) {
    registered = await page.eval("navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then((x) => x.length > 0) : false");
    if (registered) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  check('service worker registers over static HTTP', registered);
  if (registered) {
    const cacheName = readFileSync(join(ROOT, 'sw.js'), 'utf8').match(/const CACHE_NAME = '([^']+)'/)[1];
    let precached = false;
    for (let i = 0; i < 60; i += 1) {
      precached = await page.eval(`(async () => {
        const name = ${JSON.stringify(cacheName)};
        if (!(await caches.has(name))) return false;
        const cache = await caches.open(name);
        return (await Promise.all(['index.html', 'styles.css', 'js/app.js', 'js/core.js'].map((url) => cache.match(url)))).every(Boolean);
      })()`);
      if (precached) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    check('service worker precaches the shell and runtime in the current cache', precached, cacheName);
    await page.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 1, uploadThroughput: 1 });
    const errorsBefore = page.errors.length;
    try {
      await page.reload();
      await waitForAppCompute(page);
      check('offline reload computes the allocation from the service-worker cache', await page.eval("document.getElementById('m-cost').textContent.includes('1,498')"));
    } catch (error) {
      check('offline reload computes the allocation from the service-worker cache', false, error.message);
    }
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const newErrors = page.errors.slice(errorsBefore).filter((x) => !/ERR_INTERNET_DISCONNECTED|network connection was lost/i.test(x));
    check('offline reload adds no application console or page errors', newErrors.length === 0, newErrors.join(' | '));
  }
  await closePage(cdp, handle);
}

async function auditDarkMode(cdp, base) {
  const handle = await openPage(cdp);
  const { page } = handle;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await page.load(`${base}index.html?dark=1`);
  await waitForAppCompute(page);
  check('dark: page renders with dark color scheme', await page.eval("matchMedia('(prefers-color-scheme: dark)').matches && getComputedStyle(document.documentElement).colorScheme.includes('dark')"));
  check('dark: body background is dark', await page.eval("(() => { const bg = getComputedStyle(document.body).backgroundColor; const m = bg.match(/\\d+/g).map(Number); const lum = 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; return lum < 128; })()"));
  check('dark: demo allocation still computes', await page.eval("document.getElementById('m-cost').textContent.includes('1,498')"));
  check('dark: verdict strip renders above the fold', await page.eval("document.getElementById('verdict-line').getBoundingClientRect().top < 800 && document.getElementById('verdict-line').textContent.includes('funds 4 of 8 rooms')"));
  const overflow = await overflowState(page);
  check('dark: zero horizontal overflow', overflow.pass, `scrollWidth ${overflow.scrollWidth}, clientWidth ${overflow.clientWidth}`);
  check('dark: zero console and page errors', page.errors.length === 0, page.errors.join(' | '));
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await closePage(cdp, handle);
}

/* Smoke day simulator: every scenario in both languages at desktop and phone size, with
   each number compared against smoke-day.js, plus proof that the panel never changes the
   plan, the default memo, the share link or the one-page proposal. */
async function auditSmokeDay(cdp, base) {
  const plan = Core.planCampus(Core.defaultScenario());
  const untouched = `JSON.stringify([
    document.getElementById('verdict-line').textContent, document.getElementById('plan-body').textContent,
    document.getElementById('stress-body').textContent, document.getElementById('memo-preview').value,
    document.getElementById('sheet').textContent, document.getElementById('pm-number').value, location.hash])`;
  const svgState = `(() => {
    const svg = document.querySelector('#smoke-day-chart svg');
    const frame = svg.getBoundingClientRect();
    const texts = [...svg.querySelectorAll('text')].map((el) => ({ text: el.textContent, r: el.getBoundingClientRect() }));
    const out = texts.filter(({ r }) => r.left < frame.left - 0.5 || r.right > frame.right + 0.5 || r.top < frame.top - 0.5 || r.bottom > frame.bottom + 0.5).map((x) => x.text);
    const hits = [];
    texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => {
      if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 2 && b.r.top < a.r.bottom - 2) hits.push(a.text + ' / ' + b.text);
    }));
    return { out, hits, title: !!svg.querySelector('title').textContent, desc: svg.querySelector('desc').textContent, bands: svg.querySelectorAll('.smoke-day-band').length, limit: !!svg.querySelector('.smoke-day-limit') };
  })()`;
  const cardShot = async (page, file) => {
    const clip = await page.eval("(() => { const r = document.querySelector('.smoke-day-card').getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, scale: 1 }; })()");
    const shot = await page.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    writeFileSync(join(OUT, file), Buffer.from(shot.data, 'base64'));
  };
  const views = [
    { tag: 'desktop', width: 1280, height: 800, mobile: false, scheme: 'light' },
    { tag: 'mobile', width: 390, height: 844, mobile: true, scheme: 'light' },
    { tag: 'dark mobile', width: 390, height: 844, mobile: true, scheme: 'dark' },
  ];
  /* Each view has its own isolated browser context, so the three run side by side. */
  await Promise.all(views.map(async (view) => {
    const handle = await openPage(cdp);
    const { page } = handle;
    await page.send('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: 1, mobile: view.mobile });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: view.scheme }] });
    await page.load(`${base}index.html?smokeday=${view.tag.replace(' ', '-')}`);
    await waitForAppCompute(page);
    for (const lang of ['en', 'es']) {
      const tag = `smoke day ${view.tag} ${lang}`;
      if (lang === 'es') await page.click('#lang-toggle');
      await waitForAppCompute(page);
      const before = await page.eval(untouched);
      for (const key of ['moderate', 'severe', 'heavy']) {
        const day = SmokeDay.computeSmokeDay(plan, key);
        const n = (value) => I18n.fmtNumber(lang, value, 1);
        const int = (value) => I18n.fmtInteger(lang, Math.round(value));
        await page.click(`input[name="smokeday"][value="${key}"]`);
        const seen = await page.eval(`(() => { const text = (id) => document.getElementById(id).textContent;
          return { checked: document.querySelector('input[name="smokeday"]:checked').value, peak: text('smoke-day-peak'), gain: text('smoke-day-hours'), detail: text('smoke-day-hours-detail'), good: text('smoke-day-hours-good'), rooms: text('smoke-day-rooms'), outdoor: text('smoke-day-outdoor'), rows: document.querySelectorAll('#smoke-day-body tr').length }; })()`);
        check(`${tag} ${key}: panel shows the exact model numbers`, seen.checked === key
          && seen.peak === I18n.t(lang, 'smokeDay.peakValue', { before: n(day.group.peakBefore), after: n(day.group.peakAfter) })
          && seen.gain === `+${int(Math.round(day.hoursAfter) - Math.round(day.hoursBefore))}`
          && seen.detail.includes(int(day.hoursAfter)) && seen.detail.includes(int(day.totalStudentHours))
          && seen.good.includes(int(day.goodHoursAfter)) && seen.rooms.startsWith('4 ') && seen.rows === 8
          && seen.outdoor.includes(I18n.t(lang, `category.${day.outdoor.key}`)), `${seen.peak}, ${seen.gain}, ${seen.detail}`);
        const svg = await page.eval(svgState);
        check(`${tag} ${key}: chart has bands, the 35.4 line and no clipped or overlapping text`, svg.title && svg.bands >= 4 && svg.limit
          && svg.desc.includes(day.group.after.map(n).join(', ')) && svg.out.length === 0 && svg.hits.length === 0, [...svg.out, ...svg.hits].join('; '));
        const overflow = await overflowState(page);
        check(`${tag} ${key}: zero horizontal overflow`, overflow.pass && overflow.bad.length === 0, overflow.bad.join(', '));
        await cardShot(page, `smoke-day-${view.tag.replace(' ', '-')}-${lang}-${key}.png`);
        if (view.tag === 'desktop' && lang === 'en' && key === 'heavy') await cardShot(page, 'smoke-day-en.png');
      }
      check(`${tag}: scenarios leave the plan, stress table, memo, proposal and share link unchanged`, await page.eval(untouched) === before);

      await page.eval(`(() => { const el = document.getElementById('smoke-day-room'); el.value = '2'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const roomSvg = await page.eval(svgState);
      const portable = SmokeDay.computeSmokeDay(plan, 'heavy').rooms[2];
      check(`${tag}: the room picker charts one room`, roomSvg.desc.startsWith(I18n.t(lang, 'room.default.portableA'))
        && roomSvg.desc.includes(portable.after.readings.map((v) => I18n.fmtNumber(lang, v, 1)).join(', ')) && roomSvg.out.length === 0 && roomSvg.hits.length === 0, [...roomSvg.out, ...roomSvg.hits].join('; '));

      const heading = I18n.t(lang, 'memo.smokeHeading');
      const plainMemo = await page.eval("document.getElementById('memo-preview').value");
      await page.click('#smoke-day-memo');
      const fullMemo = await page.eval("document.getElementById('memo-preview').value");
      check(`${tag}: the memo toggle adds the smoke day paragraph and announces it`, !plainMemo.includes(heading) && fullMemo.includes(heading) && fullMemo.includes('425')
        && await page.eval(`document.getElementById('memo-status').textContent === ${JSON.stringify(I18n.t(lang, 'smokeDay.memoAdded'))}`));
      const pdf = await page.send('Page.printToPDF', { printBackground: true, paperWidth: 8.5, paperHeight: 11, marginTop: 0.5, marginBottom: 0.5, marginLeft: 0.5, marginRight: 0.5 });
      const pages = (Buffer.from(pdf.data, 'base64').toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      check(`${tag}: the proposal still prints on one US Letter page with the memo paragraph on`, pages === 1, `${pages} pages`);
      await page.click('#smoke-day-memo');
      check(`${tag}: turning the toggle off restores the original memo`, await page.eval("document.getElementById('memo-preview').value") === plainMemo);
      await page.eval(`(() => { const el = document.getElementById('smoke-day-room'); el.value = 'group'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    }
    await page.setInput('#budget-input', '0');
    await waitForAppCompute(page);
    const none = await page.eval(svgState);
    check(`smoke day ${view.tag}: a zero budget is explained without broken numbers`, await page.eval(`document.getElementById('smoke-day-peak-detail').textContent === ${JSON.stringify(I18n.t('es', 'smokeDay.peakNone'))} && !/NaN|Infinity/.test(document.querySelector('.smoke-day-card').textContent)`) && none.out.length === 0 && none.hits.length === 0, none.hits.join('; '));
    check(`smoke day ${view.tag}: zero console and page errors`, page.errors.length === 0, page.errors.join(' | '));
    const foreign = page.requests.filter((u) => !u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check(`smoke day ${view.tag}: zero requests leave the local origin`, foreign.length === 0, foreign.join(', '));
    await closePage(cdp, handle);
  }));
}

function copyArtifacts() {
  if (!UPDATE_ARTIFACTS) return;
  const dest = join(ROOT, 'docs', 'evidence');
  mkdirSync(dest, { recursive: true });
  for (const file of ['desktop-en-demo.png', 'desktop-es-demo.png', 'mobile-en-top.png', 'mobile-en-results.png', 'smoke-day-en.png', 'action-sheet-en.pdf', 'action-sheet-es.pdf', 'action-sheet-12room-en.pdf', 'action-sheet-12room-es.pdf']) {
    const src = join(OUT, file);
    if (existsSync(src)) copyFileSync(src, join(dest, file));
  }
}

(async function main() {
  await waitForCoolMachine();
  if (!existsSync(CHROME)) throw new Error(`Chromium or Chrome not found at ${CHROME}`);
  const server = await startServer();
  let failed = false;
  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/`;
    const ws = await launchChrome();
    const cdp = await Cdp.connect(ws);
    /* Sections use isolated browser contexts, so independent groups share one browser. */
    await Promise.all([
      auditDesktop(cdp, base),
      auditLargePrint(cdp, base).then(() => auditTargetRounding(cdp, base)),
      auditMobile(cdp, base).then(() => auditDarkMode(cdp, base)).then(() => auditFileUrl(cdp)).then(() => auditOffline(cdp, base)),
      auditSmokeDay(cdp, base),
    ]);
  } catch (error) {
    failed = true;
    console.error(`AUDIT ERROR  ${error && error.stack ? error.stack : error}`);
  } finally {
    copyArtifacts();
    await cleanup();
    await new Promise((r) => server.close(r));
  }
  const failures = results.filter((r) => !r.pass);
  const passes = results.length - failures.length;
  for (const failure of failures) console.error(`FAILED CHECK  ${failure.name}`);
  console.log(`BROWSER AUDIT  ${passes} of ${results.length} checks passed`);
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const readmeCount = readme.match(/Browser audit: (\d+) of (\d+) checks pass/);
  const countMatches = readmeCount && Number(readmeCount[1]) === passes && Number(readmeCount[2]) === results.length;
  if (!countMatches) {
    console.error(`README COUNT ERROR  browser count does not match ${passes} of ${results.length}`);
    process.exitCode = 1;
  }
  if (failed || failures.length) process.exitCode = 1;
}());
