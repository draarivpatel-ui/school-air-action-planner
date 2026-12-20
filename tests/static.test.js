'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, statSync, existsSync } = require('node:fs');
const { join, extname } = require('node:path');

const ROOT = join(__dirname, '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const html = read('index.html');
const css = read('styles.css');
const sw = read('sw.js');
const RUNTIME = ['index.html', 'styles.css', 'sw.js', 'js/core.js', 'js/i18n.js', 'js/app.js'];
const runtime = Object.fromEntries(RUNTIME.map((f) => [f, read(f)]));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules' || name === '.DS_Store') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const TEXT_EXT = new Set(['.html', '.css', '.js', '.json', '.md', '.txt', '.yml', '.yaml', '']);
const textFiles = walk(ROOT).filter((p) => TEXT_EXT.has(extname(p)));

const csp = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';

test('page declares a Content-Security-Policy meta tag', () => {
  assert.ok(csp.length > 0);
});

for (const directive of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'none'", "font-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-src 'none'", "worker-src 'self'"]) {
  test(`CSP includes ${directive}`, () => assert.ok(csp.includes(directive)));
}

test('CSP never allows unsafe-inline, unsafe-eval or a wildcard', () => {
  assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(csp));
});

test('zero external URLs are loaded by runtime HTML, CSS, JavaScript or the service worker', () => {
  const allowed = new Set(['http://www.w3.org/2000/svg']);
  for (const [name, src] of Object.entries(runtime)) {
    for (const m of src.matchAll(/https?:\/\/[^\s'")]+/g)) assert.ok(allowed.has(m[0]), `${name}: ${m[0]}`);
  }
});

test('no web fonts, CSS imports or remote url() in styles', () => {
  assert.ok(!/@font-face|@import|fonts\.googleapis|url\(/.test(css));
});

test('app code has no analytics, network API, beacon or socket use', () => {
  for (const name of ['js/core.js', 'js/i18n.js', 'js/app.js']) {
    assert.ok(!/\bfetch\(|XMLHttpRequest|sendBeacon|new WebSocket|EventSource|gtag|analytics/.test(runtime[name]), name);
  }
});

test('service worker only fetches same-origin GET requests', () => {
  assert.ok(sw.includes('event.request.method !== \'GET\''));
  assert.ok(sw.includes('url.origin !== self.location.origin'));
});

test('favicon is an inline data URL so the browser makes no extra request', () => {
  assert.ok(html.includes('<link rel="icon" href="data:,">'));
});

test('scripts and styles load by relative classic paths that work from file://', () => {
  assert.ok(html.includes('href="styles.css"'));
  for (const src of ['js/core.js', 'js/i18n.js', 'js/app.js']) assert.ok(html.includes(`src="${src}"`));
  assert.ok(!/<script[^>]+type="module"/.test(html));
  assert.ok(/<script src="js\/core\.js" defer><\/script>/.test(html));
  assert.ok(!/(src|href)="\//.test(html));
});

test('service worker precaches with cache reload requests', () => {
  assert.ok(sw.includes("cache: 'reload'"));
  assert.ok(sw.includes('caches.open(CACHE_NAME)'));
  assert.ok(sw.includes('cache.addAll'));
});

test('service worker refreshes online, falls back offline and only deletes its own cache family', () => {
  assert.ok(sw.includes('async function networkFirst(request)'));
  assert.ok(sw.includes('function cacheKey(request)'));
  assert.ok(sw.indexOf('await fetch(request)') < sw.indexOf('caches.match(key, { ignoreSearch: true })'));
  assert.ok(sw.includes('name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME'));
  assert.ok(sw.includes('cache.put(key, response.clone())'));
});

test('every service worker precache asset exists', () => {
  const list = (sw.match(/const ASSETS = \[([\s\S]*?)\];/) || [])[1] || '';
  const assets = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((a) => a !== './');
  assert.ok(assets.length >= 5);
  for (const asset of assets) assert.ok(existsSync(join(ROOT, asset)), asset);
});

test('.nojekyll exists for static hosting without a build step', () => {
  assert.ok(existsSync(join(ROOT, '.nojekyll')));
});

test('no innerHTML, outerHTML, insertAdjacentHTML, document.write, eval or Function in runtime JavaScript', () => {
  for (const name of ['js/core.js', 'js/i18n.js', 'js/app.js', 'sw.js']) {
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(runtime[name]), name);
  }
});

test('no inline script, inline handlers or style attributes in the page', () => {
  const scripts = (html.match(/<script/g) || []).length;
  assert.equal(scripts, 3);
  assert.ok(!/\son[a-z]+="/i.test(html));
  assert.ok(!/\sstyle="/i.test(html));
  assert.ok(!/<style/i.test(html));
});

test('app code never sets a style attribute', () => {
  assert.ok(!/setAttribute\('style'|\.style\.cssText/.test(runtime['js/app.js']));
});

test('html has a lang attribute and viewport meta', () => {
  assert.ok(/<html lang="en">/.test(html));
  assert.ok(/name="viewport" content="width=device-width, initial-scale=1"/.test(html));
});

test('exactly one visible app h1 plus one print h1 and neither has an eyebrow or tagline inside the masthead', () => {
  assert.equal((html.match(/<h1[ >]/g) || []).length, 2);
  const head = html.slice(html.indexOf('<header class="masthead">'), html.indexOf('</header>'));
  assert.ok(/<h1 data-i18n="app\.title">School Air Action Planner<\/h1>\s*<button/.test(head));
  assert.ok(!/<p|<small|class="(eyebrow|kicker|tagline|subtitle)"/.test(head));
});

test('PM2.5 and budget inputs have labels and validation references available', () => {
  for (const id of ['pm-number', 'pm-slider', 'budget-input']) {
    assert.ok(new RegExp(`<label[^>]+for="${id}"`).test(html), id);
  }
  assert.ok(html.includes('id="pm-error" role="alert"'));
  assert.ok(html.includes('id="budget-error" role="alert"'));
});

test('radio groups sit in fieldsets with legends', () => {
  const fieldsets = (html.match(/<fieldset/g) || []).length;
  const legends = (html.match(/<legend/g) || []).length;
  assert.equal(fieldsets, 2);
  assert.equal(legends, 2);
});

test('results announce through one debounced polite live region without noisy visual status regions', () => {
  assert.ok(/id="status-live" class="visually-hidden" role="status" aria-live="polite"/.test(html));
  assert.ok(!/id="status" class="status" role="status"/.test(html));
  assert.ok(!/class="judge-proof" id="judge-proof" role="status"/.test(html));
  assert.ok(runtime['js/app.js'].includes('announceStatus(statusText)'));
});

test('room inventory exposes a validation message and corrects numeric values on change', () => {
  assert.ok(html.includes('id="rooms-error" role="alert"'));
  assert.ok(runtime['js/app.js'].includes('updateRoomValidation()'));
  assert.ok(runtime['js/app.js'].includes("setRoomField(index, field, el.value)"));
  assert.ok(runtime['js/app.js'].includes('Core.sanitizeRoom(scenario.rooms[index], index)'));
});

test('room inventory inputs are wide enough for portable names and five-digit areas', () => {
  assert.ok(/\.room-table input\[type="number"\] \{[^}]*width: 8.5ch/.test(css));
  assert.ok(/\.room-table input\.room-name \{[^}]*width: 21ch/.test(css));
});

test('skip link uses JavaScript focus control for its results target', () => {
  assert.ok(runtime['js/app.js'].includes("document.querySelector('.skip').addEventListener('click'"));
  assert.ok(runtime['js/app.js'].includes("target.focus({ preventScroll: true })"));
  assert.ok(html.includes('<a class="skip" href="#results"'));
  assert.ok(/<section class="results" id="results" aria-labelledby="results-heading" tabindex="-1">/.test(html));
});

test('invalid input disables export and hides stale print output', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes("$('print-btn').disabled = !valid"));
  assert.ok(app.includes("$('csv-btn').disabled = !valid"));
  assert.ok(app.includes("$('sheet').setAttribute('data-invalid', 'true')"));
  assert.ok(css.includes('.sheet[data-invalid="true"] { display: none !important; }'));
});

test('funded impact strip and unweighted-sensitivity disclosure are rendered', () => {
  assert.ok(html.includes('id="impact-strip"'));
  assert.ok(html.includes('data-i18n="methods.weighting"'));
  assert.ok(runtime['js/app.js'].includes('renderImpact(currentPlan.summary)'));
});

test('CSV download prepends a UTF-8 BOM for spreadsheet compatibility', () => {
  assert.ok(runtime['js/app.js'].includes('new Blob([`\\uFEFF${csv}`], { type:'));
});

test('target outcomes use text as well as color on screen and in print', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes('targetFinalText(row)'));
  assert.ok(app.includes("t(row.targetMet ? 'targetMet' : 'targetMissed')"));
  assert.ok((app.match(/targetFinalText\(row\)/g) || []).length >= 3);
});

test('next-funding copy prices one added unit and avoids contradictory first-unit wording', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes("t('next.rowMerv'"));
  assert.ok(app.includes("total === 1 ? 'next.rowFirst' : 'next.rowUnit'"));
  assert.ok(runtime['js/i18n.js'].includes('Add 1 more {unit}'));
  assert.ok(runtime['js/i18n.js'].includes('Add a {unit}'));
  assert.ok(runtime['js/i18n.js'].includes('({total} total)'));
});

test('typing recompute is debounced and exports flush a pending recompute', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes('scheduleRenderAll({ syncControls: false })'));
  assert.ok(app.includes('}, 150);'));
  assert.ok(app.includes('flushScheduledRender();'));
});

test('preset controls resynchronize after edits and removal restores keyboard focus', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes('else syncPresetControls();'));
  assert.ok(app.includes('nextFocus.focus()'));
});

test('static fallback text matches the narrowed runtime preset and next-funding copy', () => {
  assert.ok(html.includes('Run wildfire smoke demo'));
  assert.ok(html.includes('Full-campus grant round'));
  assert.ok(html.includes('Best single additions if more funding arrives'));
  assert.ok(!html.includes('Run smoke-day budget demo'));
  assert.ok(!html.includes('District planning round'));
});

test('print impact appears before strict coverage in document order', () => {
  assert.ok(html.indexOf('id="s-impact"') < html.indexOf('id="s-coverage"'));
  assert.ok(runtime['js/i18n.js'].includes('print.coverageLineStuck'));
  assert.ok(runtime['js/i18n.js'].includes('print.coverageLineNone'));
});

test('print honesty label sits inside the budget summary rather than under the title', () => {
  const subtitle = html.indexOf('data-i18n="print.subtitle"');
  assert.ok(subtitle > html.indexOf('data-i18n="print.summary"'));
  assert.ok(html.indexOf('id="sheet-title"') < subtitle);
  const headStart = html.lastIndexOf('<header', html.indexOf('id="sheet-title"'));
  const headEnd = html.indexOf('</header>', headStart);
  assert.ok(headStart >= 0 && headEnd > headStart);
  assert.ok(subtitle > headEnd, 'subtitle must not sit inside the print header block under the title');
});

test('existing-filter column follows room type so the MERV-gating input is visible first', () => {
  const typePos = html.indexOf('data-i18n="table.type"');
  const filterPos = html.indexOf('data-i18n="table.filtration"');
  const areaPos = html.indexOf('data-i18n="table.area"');
  assert.ok(typePos < filterPos && filterPos < areaPos);
  const app = runtime['js/app.js'];
  assert.ok(app.indexOf("dataset.roomField = 'filtration'") < app.indexOf("const numeric = ["));
});

test('printing and page hiding flush a pending debounced recompute', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes("window.addEventListener('beforeprint', flushScheduledRender)"));
  assert.ok(app.includes("window.addEventListener('pagehide', flushScheduledRender)"));
});

test('raw outdoor input and AQI-truncated values are distinct in print and CSV vocabulary', () => {
  assert.ok(runtime['js/i18n.js'].includes('print.outdoorDetail'));
  assert.ok(runtime['js/core.js'].includes('outdoor_pm25_input'));
  assert.ok(runtime['js/core.js'].includes('outdoor_pm25_aqi_truncated'));
});

test('tables sit in labelled horizontal scroll regions', () => {
  assert.ok(html.includes('role="region" data-i18n-aria="rooms.scroll"'));
  assert.ok(html.includes('role="region" data-i18n-aria="purchases.scroll"'));
  assert.ok(/\.table-wrap \{[^}]*overflow-x: auto/.test(css));
});

test('dynamic room controls receive accessible aria labels in app code', () => {
  for (const key of ['aria.roomName', 'aria.roomType', 'aria.roomArea', 'aria.roomCeiling', 'aria.roomStudents', 'aria.roomHours', 'aria.roomFiltration', 'aria.removeRoom']) {
    assert.ok(runtime['js/app.js'].includes(key), key);
  }
});

test('allocation chart is drawn as SVG with title and description', () => {
  assert.ok(runtime['js/app.js'].includes("svgEl('svg'"));
  assert.ok(runtime['js/app.js'].includes("svgEl('title'"));
  assert.ok(runtime['js/app.js'].includes("svgEl('desc'"));
  assert.ok(runtime['js/app.js'].includes("role: 'img'"));
});

test('category meaning never relies on colour alone because category name, number and meter are rendered', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes("cat.textContent"));
  assert.ok(app.includes("value.textContent"));
  assert.ok(app.includes("el.classList.toggle('on'"));
});

test('touch targets are sized to at least 44 px in CSS', () => {
  assert.ok(/button \{[^}]*min-width: 44px; min-height: 44px/.test(css));
  assert.ok(/\.seg > span \{[^}]*min-height: 44px/.test(css));
  assert.ok(/\.judge-run, \.demo \{[^}]*min-height: 52px/.test(css));
  assert.ok(/\.print, \.secondary \{[^}]*min-height: 44px/.test(css));
  assert.ok(/\.room-table input, \.room-table select, \.plan-table input \{[^}]*min-height: 44px/.test(css));
});

test('focus is always visible', () => {
  assert.ok(/:focus-visible \{ outline: 3px solid/.test(css));
});

test('reduced motion turns off transitions and animations', () => {
  assert.ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]*transition: none !important; animation: none !important/.test(css));
});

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
  ['ink', 'sel'], ['ink', 'good-bg'], ['ink', 'moderate-bg'], ['ink', 'usg-bg'], ['ink', 'unhealthy-bg'],
  ['ink', 'very-bg'], ['hazard-ink', 'hazard-bg'], ['focus', 'paper'],
];
for (const [fg, bg] of pairs) {
  test(`contrast ${fg} on ${bg} is at least 4.5 to 1`, () => {
    assert.ok(tokens[fg] && tokens[bg], `${fg} ${bg} defined`);
    assert.ok(ratio(tokens[fg], tokens[bg]) >= 4.5, `${ratio(tokens[fg], tokens[bg]).toFixed(2)}`);
  });
}

test('print uses US Letter with half-inch margins', () => {
  assert.ok(/@page \{ size: letter; margin: 0\.5in; \}/.test(css));
});

test('print hides the interactive app and shows the proposal', () => {
  const p = css.slice(css.indexOf('@media print'));
  assert.ok(/\.app \{ display: none !important; \}/.test(p));
  assert.ok(/\.sheet \{ display: block;/.test(p));
});

test('print proposal has slots for date, outdoor context, budget, plan, methods and boundaries', () => {
  for (const id of ['s-date', 's-outdoor', 's-budget', 's-coverage', 's-exposure', 's-impact', 's-plan-body', 's-cost-range', 's-boundaries']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
});

for (const label of [
  'Modeled projection, not a live sensor feed or a measurement.',
  'Screening aid only. It is not medical advice and does not measure health outcomes.',
  'Demonstration rooms and costs are planning inputs. The prototype has not been piloted in a school.',
]) {
  test(`honesty label is in the page markup: ${label.slice(0, 34)}`, () => assert.ok(html.includes(label)));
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

const PRIVATE = new RegExp(['\\/Us', 'ers\\/', '|@gm', 'ail\\.com', '|agent-perf', '-env'].join(''));

test('no home folder paths or personal emails in any text file', () => {
  const bad = [];
  for (const f of textFiles) {
    const s = readFileSync(f, 'utf8');
    if (PRIVATE.test(s)) bad.push(f);
  }
  assert.deepEqual(bad, []);
});

test('print proposal is hidden by CSS rather than a permanent aria-hidden attribute', () => {
  assert.ok(!/<section class="sheet" id="sheet" aria-hidden="true"/.test(html));
  assert.ok(/\.sheet \{ display: none; \}/.test(css));
});

test('package scripts expose npm test and npm run check with zero dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.test, 'node scripts/run-tests.js');
  assert.equal(pkg.scripts.check, 'node scripts/check.js');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});

test('responsive grids allow wide cards to shrink into their internal scroll regions', () => {
  assert.ok(css.includes('.layout > *, .controls > *, .workarea > *, .results > *, #results-content > *, .card { min-width: 0; }'));
  assert.ok(/\.table-wrap \{[^}]*overflow-x: auto/.test(css));
});

test('error panels use complete borders rather than one-sided border bars', () => {
  const pmError = (css.match(/\.pm-error \{[\s\S]*?\n\}/) || [''])[0];
  const invalid = (css.match(/\.invalid-output \{[^}\n]+\}/) || [''])[0];
  assert.ok(!/border-left|border-right|border-top:|border-bottom:/.test(pmError));
  assert.ok(!/border-left|border-right|border-top:|border-bottom:/.test(invalid));
  assert.ok(pmError.includes('border: 1.5px solid'));
  assert.ok(invalid.includes('border: 1.5px solid'));
});

test('allocation chart measures its host and wraps SVG action labels', () => {
  assert.ok(runtime['js/app.js'].includes('host.clientWidth'));
  assert.ok(runtime['js/app.js'].includes('chartWrap(formatAction(row.action)'));
  assert.ok(css.includes('.bar-action'));
});
