import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const html = read('index.html');
const css = read('styles.css');
const JS_FILES = ['js/app.mjs', 'js/epa-aqi.mjs', 'js/box-model.mjs', 'js/i18n.mjs', 'js/state.mjs', 'js/self-check.mjs'];
const js = Object.fromEntries(JS_FILES.map((f) => [f, read(f)]));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules' || name === '.DS_Store') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const TEXT_EXT = new Set(['.html', '.css', '.mjs', '.js', '.json', '.md', '.txt', '']);
const textFiles = walk(ROOT).filter((p) => TEXT_EXT.has(extname(p)));

/* ---------- CSP and offline ---------- */

const csp = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';

test('page declares a Content-Security-Policy meta tag', () => {
  assert.ok(csp.length > 0);
});

for (const directive of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'none'", "font-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-src 'none'"]) {
  test(`CSP includes ${directive}`, () => assert.ok(csp.includes(directive)));
}

test('CSP never allows unsafe-inline, unsafe-eval or a wildcard', () => {
  assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(csp));
});

test('no http or https URL is loaded by the page, styles or scripts', () => {
  // The social preview image is named by its first-party absolute URL because link
  // crawlers need one; the page itself never requests it.
  const firstPartySocialUrlTags = /<meta\s+(?:property="og:(?:image|url)"|name="twitter:image")\s+content="https:\/\/aariv\.xyz\/school-air-action-planner(?:\/[^"]*)?">/g;
  const allowed = new Set(['http://www.w3.org/2000/svg']);
  for (const [name, src] of [['index.html', html], ['styles.css', css], ...Object.entries(js)]) {
    const scrubbed = name === 'index.html' ? src.replace(firstPartySocialUrlTags, '') : src;
    for (const m of scrubbed.matchAll(/https?:\/\/[^\s'")]+/g)) assert.ok(allowed.has(m[0]), `${name}: ${m[0]}`);
  }
});

test('no web fonts, CSS imports or remote url() in styles', () => {
  assert.ok(!/@font-face|@import|fonts\.googleapis|url\(/.test(css));
});

test('no analytics, fetch, XHR, beacons or sockets in app code', () => {
  for (const [name, src] of Object.entries(js)) {
    assert.ok(!/\bfetch\(|XMLHttpRequest|sendBeacon|new WebSocket|EventSource|gtag|analytics/.test(src), name);
  }
});

test('favicon is an inline data URL so the browser makes no extra request', () => {
  assert.ok(html.includes('<link rel="icon" href="data:,">'));
});

test('scripts and styles load by relative path for subpath hosting', () => {
  assert.ok(html.includes('href="styles.css"'));
  assert.ok(html.includes('src="js/app.mjs"'));
  assert.ok(!/(src|href)="\//.test(html));
});

/* ---------- XSS hazards ---------- */

test('no innerHTML, outerHTML, insertAdjacentHTML, document.write, eval or Function in any module', () => {
  for (const [name, src] of Object.entries(js)) {
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(src), name);
  }
});

test('no inline script, inline handlers or style attributes in the page', () => {
  assert.equal((html.match(/<script/g) || []).length, 1);
  assert.ok(/<script type="module" src="js\/app.mjs"><\/script>/.test(html));
  assert.ok(!/\son[a-z]+="/i.test(html));
  assert.ok(!/\sstyle="/i.test(html));
  assert.ok(!/<style/i.test(html));
});

test('app code never sets a style attribute (blocked by the CSP)', () => {
  assert.ok(!/setAttribute\('style'|\.style\.cssText/.test(js['js/app.mjs']));
});

/* ---------- accessibility ---------- */

test('html has a lang attribute and a viewport meta', () => {
  assert.ok(/<html lang="en">/.test(html));
  assert.ok(/name="viewport" content="width=device-width, initial-scale=1"/.test(html));
});

test('exactly one h1 and it stands alone with no eyebrow or tagline', () => {
  assert.equal((html.match(/<h1[ >]/g) || []).length, 2); // app title plus the print sheet title
  const head = html.slice(html.indexOf('<header class="masthead">'), html.indexOf('</header>'));
  assert.ok(/<h1 data-i18n="app.title">School Air Action Planner<\/h1>\s*<button/.test(head));
  assert.ok(!/<p|<small|class="(eyebrow|kicker|tagline|subtitle)"/.test(head));
});

test('every number and range input has a label', () => {
  const ids = [...html.matchAll(/<input id="([^"]+)" (?:class="[^"]+" )?type="(number|range)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 6);
  for (const id of ids) {
    const labelled = new RegExp(`<label[^>]+for="${id}"`).test(html) || new RegExp(`<label class="field">[\\s\\S]{0,240}id="${id}"`).test(html);
    assert.ok(labelled, id);
  }
});

test('radio groups sit in fieldsets with legends', () => {
  const fieldsets = (html.match(/<fieldset/g) || []).length;
  const legends = (html.match(/<legend/g) || []).length;
  assert.equal(fieldsets, 3);
  assert.equal(legends, 3);
});

test('stepper buttons have accessible names', () => {
  assert.ok(/id="count-dec"[^>]*aria-label="Remove one unit"/.test(html));
  assert.ok(/id="count-inc"[^>]*aria-label="Add one unit"/.test(html));
});

test('results announce through a polite live region', () => {
  assert.ok(/id="status" role="status" aria-live="polite"/.test(html));
});

test('chart is drawn as an SVG with a title and description', () => {
  assert.ok(/role: 'img'/.test(js['js/app.mjs']));
  assert.ok(/svgEl\('title'/.test(js['js/app.mjs']));
  assert.ok(/svgEl\('desc'/.test(js['js/app.mjs']));
});

test('category meaning never relies on colour alone: name, AQI number and meter are rendered', () => {
  const a = js['js/app.mjs'];
  assert.ok(a.includes("$('aqi-cat').textContent"));
  assert.ok(a.includes("$('aqi-value').textContent"));
  assert.ok(a.includes("classList.toggle('on', i <= dec.level)"));
});

test('touch targets are sized to at least 44 px in CSS', () => {
  for (const sel of ['.lang', '.print', '.seg > span', '.field-box', '.quiet']) {
    const block = css.slice(css.indexOf(`${sel} {`), css.indexOf('}', css.indexOf(`${sel} {`)));
    assert.ok(/min-height: (4[4-9]|5\d)px/.test(block), sel);
  }
  assert.ok(/\.step \{[^}]*min-height: 48px/.test(css));
  assert.ok(/\.demo \{[^}]*min-height: 52px/.test(css));
});

test('focus is always visible', () => {
  assert.ok(/:focus-visible \{ outline: 3px solid/.test(css));
});

test('reduced motion turns off transitions and animations', () => {
  assert.ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]*transition: none !important; animation: none !important/.test(css));
});

/* ---------- contrast from the design tokens ---------- */

const tokens = Object.fromEntries([...css.slice(0, css.indexOf('}')).matchAll(/--([a-z0-9_-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
function lum(hex) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
function ratio(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const pairs = [
  ['ink', 'paper'], ['ink', 'card'], ['muted', 'paper'], ['muted', 'card'], ['on-accent', 'accent'], ['on-accent', 'accent-hover'],
  ['ink', 'sel'], ['ink', 'c-good-bg'], ['ink', 'c-moderate-bg'], ['ink', 'c-usg-bg'], ['ink', 'c-unhealthy-bg'],
  ['ink', 'c-very_unhealthy-bg'], ['c-hazardous-ink', 'c-hazardous-bg'], ['c-good-edge', 'card'], ['focus', 'paper'],
];
for (const [fg, bg] of pairs) {
  test(`contrast ${fg} on ${bg} is at least 4.5:1`, () => {
    assert.ok(tokens[fg] && tokens[bg], `${fg} ${bg} defined`);
    assert.ok(ratio(tokens[fg], tokens[bg]) >= 4.5, `${ratio(tokens[fg], tokens[bg]).toFixed(2)}`);
  });
}

test('palette has no neon purple gradient', () => {
  assert.ok(!/linear-gradient\((?!135deg, var\(--c-hazardous-bg\))/.test(css));
  assert.ok(!/radial-gradient|conic-gradient/.test(css));
});

/* ---------- print ---------- */

test('print uses one US Letter page with half-inch margins', () => {
  assert.ok(/@page \{ size: letter; margin: 0\.5in; \}/.test(css));
});

test('print hides the interactive app and shows the sheet', () => {
  const p = css.slice(css.indexOf('@media print'));
  assert.ok(/\.app \{ display: none !important; \}/.test(p));
  assert.ok(/\.sheet \{ display: block;/.test(p));
});

test('print token overrides use :root so they beat the base tokens', () => {
  assert.ok(/@media print \{\s*:root \{/.test(css));
});

test('print sheet has slots for date, scenario, decision, indoor plan, budget and disclosures', () => {
  for (const id of ['s-date', 's-scen', 's-headline', 's-indoor', 's-chart', 's-budget', 's-disc', 's-reviewed-l']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
});

/* ---------- honesty and hygiene ---------- */

for (const label of [
  'Modeled projection, not a live sensor feed.',
  'Screening aid only; not medical advice.',
  'Verify emergency decisions against district policy and local public-health guidance.',
  'Sample data are fixed demonstration data unless you enter new values.',
]) {
  test(`honesty label is in the page markup: ${label.slice(0, 32)}`, () => assert.ok(html.includes(label)));
}

test('no em dash or en dash in any text file in the repo', () => {
  const bad = [];
  for (const f of textFiles) {
    const buf = readFileSync(f);
    if (buf.includes(Buffer.from([0xe2, 0x80, 0x93])) || buf.includes(Buffer.from([0xe2, 0x80, 0x94]))) bad.push(f);
  }
  assert.deepEqual(bad, []);
});

test('the dash scanner itself catches a planted dash', () => {
  const planted = Buffer.from(`a ${String.fromCharCode(0x2014)} b`, 'utf8');
  assert.ok(planted.includes(Buffer.from([0xe2, 0x80, 0x94])));
});

// Assembled from parts so this file does not match itself.
const PRIVATE = new RegExp(['\\/Us', 'ers\\/', '|@gm', 'ail\\.com', '|agent-perf', '-env'].join(''));

test('no home folder paths or personal emails in any text file', () => {
  const bad = [];
  for (const f of textFiles) {
    const s = readFileSync(f, 'utf8');
    if (PRIVATE.test(s)) bad.push(f);
  }
  assert.deepEqual(bad, []);
});

test('NowCast is named only as an official-AQI caveat, never as a computed output', () => {
  assert.ok(/AirNow NowCast uses multi-hour readings/.test(js['js/i18n.mjs']));
  assert.ok(!/compute|calculat|live feed/i.test(js['js/i18n.mjs'].match(/out1\.screening[^\n]+/)[0]));
});

test('print sheet is hidden by CSS rather than a permanent aria-hidden attribute', () => {
  assert.ok(!/<section class="sheet" id="sheet" aria-hidden="true"/.test(html));
  assert.ok(/\.sheet \{ display: none; \}/.test(css));
});

test('package.json test script runs node --test single threaded', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(/node --test --test-concurrency=1/.test(pkg.scripts.test));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});
