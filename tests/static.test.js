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
const RUNTIME = ['index.html', 'styles.css', 'sw.js', 'js/core.js', 'js/budget-curve.js', 'js/stress-test.js', 'js/smoke-day.js', 'js/memo-builder.js', 'js/i18n.js', 'js/app.js'];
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

// The social preview tags name the first-party page address and preview image by absolute
// URL because link crawlers need one. The page itself never requests them.
const SOCIAL_URL_TAGS = /<meta\s+(?:property="og:(?:image|url)"|name="twitter:image")\s+content="https:\/\/aariv\.xyz\/school-air-action-planner(?:\/[^"]*)?">/g;

test('zero external URLs are loaded by runtime HTML, CSS, JavaScript or the service worker', () => {
  const allowed = new Set(['http://www.w3.org/2000/svg']);
  assert.equal((html.match(SOCIAL_URL_TAGS) || []).length, 3, 'exactly one page address and two preview image tags use the first-party address');
  for (const [name, src] of Object.entries(runtime)) {
    const scanned = name === 'index.html' ? src.replace(SOCIAL_URL_TAGS, '') : src;
    for (const m of scanned.matchAll(/https?:\/\/[^\s'")]+/g)) assert.ok(allowed.has(m[0]), `${name}: ${m[0]}`);
  }
});

test('the first-party social allowance is narrow and still rejects other hosts', () => {
  const firstParty = '<meta property="og:image" content="https://aariv.xyz/school-air-action-planner/docs/og-preview.png">';
  assert.equal(firstParty.replace(SOCIAL_URL_TAGS, ''), '');
  for (const foreign of [
    '<meta property="og:image" content="https://example.com/docs/og-preview.png">',
    '<meta property="og:image" content="https://aariv.xyz.example.com/school-air-action-planner/docs/og-preview.png">',
    '<meta name="twitter:image" content="https://aariv.xyz/other-project/docs/og-preview.png">',
    '<script src="https://aariv.xyz/school-air-action-planner/js/app.js"></script>',
  ]) {
    assert.ok(foreign.replace(SOCIAL_URL_TAGS, '').includes('https://'), foreign);
  }
});

test('no web fonts, CSS imports or remote url() in styles', () => {
  assert.ok(!/@font-face|@import|fonts\.googleapis|url\(/.test(css));
});

test('app code has no analytics, network API, beacon or socket use', () => {
  for (const name of ['js/core.js', 'js/budget-curve.js', 'js/stress-test.js', 'js/smoke-day.js', 'js/memo-builder.js', 'js/i18n.js', 'js/app.js']) {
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
  for (const src of ['js/core.js', 'js/budget-curve.js', 'js/stress-test.js', 'js/smoke-day.js', 'js/memo-builder.js', 'js/i18n.js', 'js/app.js']) assert.ok(html.includes(`src="${src}"`));
  assert.ok(!/<script[^>]+type="module"/.test(html));
  assert.ok(/<script src="js\/core\.js" defer><\/script>/.test(html));
  assert.ok(!/(src|href)="\//.test(html));
});

test('service worker precaches with cache reload requests', () => {
  assert.ok(sw.includes("cache: 'reload'"));
  assert.ok(sw.includes('caches.open(CACHE_NAME)'));
  assert.ok(sw.includes('cache.addAll'));
});

test('service worker uses navigation-only offline fallback and never caches arbitrary GETs at runtime', () => {
  // Navigation requests get a network-first fallback to the precached shell, strictly scoped to CACHE_NAME.
  assert.ok(sw.includes("event.request.mode === 'navigate'"), 'navigation-only fallback gate');
  assert.ok(!sw.includes('caches.match('), 'no origin-wide caches.match calls on a shared host');
  assert.ok(sw.includes("cache.match('index.html', { ignoreSearch: true })"), 'navigation fallback uses scoped ignoreSearch');
  // Non-navigation same-origin GETs are cache-first from the precache, then network, with no runtime cache.put.
  assert.ok(sw.includes('cache.match(event.request, { ignoreSearch: false })'), 'asset cache-first lookup is scoped');
  assert.ok(!sw.includes('cache.put('), 'no runtime cache writes for arbitrary GETs');
  // Old-cache cleanup stays scoped to this app's prefix.
  assert.ok(sw.includes('name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME'));
});

test('every service worker precache asset exists', () => {
  const list = (sw.match(/const ASSETS = \[([\s\S]*?)\];/) || [])[1] || '';
  const assets = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((a) => a !== './');
  assert.ok(assets.length >= 6);
  for (const asset of assets) assert.ok(existsSync(join(ROOT, asset)), asset);
  assert.ok(assets.includes('js/budget-curve.js'), 'budget-curve.js is precached');
  assert.ok(assets.includes('js/stress-test.js'), 'stress-test.js is precached');
  assert.ok(assets.includes('js/memo-builder.js'), 'memo-builder.js is precached');
});

test('.nojekyll exists for static hosting without a build step', () => {
  assert.ok(existsSync(join(ROOT, '.nojekyll')));
});

test('no innerHTML, outerHTML, insertAdjacentHTML, document.write, eval or Function in runtime JavaScript', () => {
  for (const name of ['js/core.js', 'js/budget-curve.js', 'js/stress-test.js', 'js/smoke-day.js', 'js/memo-builder.js', 'js/i18n.js', 'js/app.js', 'sw.js']) {
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(runtime[name]), name);
  }
});

test('no inline script, inline handlers or style attributes in the page', () => {
  const scripts = (html.match(/<script/g) || []).length;
  assert.equal(scripts, 10);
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
  assert.equal(fieldsets, 5);
  assert.equal(legends, 5);
});

test('results announce through one debounced polite live region without noisy visual status regions', () => {
  assert.ok(/id="status-live" class="visually-hidden" role="status" aria-live="polite"/.test(html));
  assert.ok(!/id="status" class="status" role="status"/.test(html));
  assert.ok(runtime['js/app.js'].includes('announceStatus(statusText)'));
});

test('the PTA question leads directly to the budget and answer before export actions', () => {
  const headerEnd = html.indexOf('</header>');
  const verdictPos = html.indexOf('class="verdict-strip"');
  const actionbarPos = html.indexOf('class="actionbar"');
  const layoutPos = html.indexOf('class="layout"');
  assert.ok(headerEnd > 0 && verdictPos > headerEnd, 'verdict strip follows the header');
  const question = html.indexOf('Which rooms should your PTA fund first for cleaner air?', verdictPos);
  const budget = html.indexOf('id="budget-input"');
  const answer = html.indexOf('id="verdict-line"');
  assert.ok(question > verdictPos && question < budget);
  assert.ok(budget < answer && answer < actionbarPos);
  assert.equal((html.slice(verdictPos, answer).match(/<input /g) || []).length, 1);
  assert.ok(verdictPos < layoutPos, 'verdict strip precedes the scenario inputs and room table');
  assert.ok(html.includes('id="verdict-line"'), 'verdict line has a stable DOM id');
  assert.ok(runtime['js/app.js'].includes('renderVerdict(currentPlan)'), 'app renders the verdict');
});

test('no audience meta-talk, meta-strip, proof box or problem tagline remains in the page or runtime', () => {
  for (const [name, src] of Object.entries(runtime)) {
    assert.ok(!/judge-strip|judge-proof|judge-title|judge-run|judge-button/i.test(src), `${name} must not reference meta UI`);
    assert.ok(!/class="problem"/i.test(src), `${name} must not have a problem tagline`);
    assert.ok(!/>Judge demo</i.test(src), `${name} must not say Judge demo`);
    assert.ok(!/Live proof\./i.test(src), `${name} must not say Live proof`);
    assert.ok(!/\bjudge\b/i.test(src), `${name} must not mention reviewers`);
  }
});

test('dark color scheme is supported with automatic tokens and light dark color-scheme', () => {
  assert.ok(/color-scheme:\s*light dark/.test(css), 'root declares color-scheme: light dark');
  assert.ok(/@media \(prefers-color-scheme: dark\)/.test(css), 'dark media query exists');
  const darkBlock = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
  for (const token of ['--paper', '--card', '--field', '--ink', '--muted', '--rule', '--rule-strong', '--accent', '--on-accent', '--sel', '--focus']) {
    assert.ok(darkBlock.includes(`${token}:`), `dark mode defines ${token}`);
  }
});

test('room inventory exposes a validation message and corrects numeric values on change', () => {
  assert.ok(html.includes('id="rooms-error" role="alert"'));
  assert.ok(runtime['js/app.js'].includes('updateRoomValidation()'));
  assert.ok(runtime['js/app.js'].includes("setRoomField(index, field, el.value)"));
  assert.ok(runtime['js/app.js'].includes('Core.sanitizeRoom(scenario.rooms[index], index, defaultRoomName(index + 1))'));
});

test('room inventory inputs are wide enough for portable names and five-digit areas', () => {
  assert.ok(/\.room-table input\[type="number"\] \{[^}]*width: 8ch/.test(css));
  assert.ok(/\.room-table input\.room-name \{[^}]*width: 18ch/.test(css));
});

test('the filter select is wide enough that MERV 8 or unknown never truncates', () => {
  const m = css.match(/\.room-table select \{[^}]*min-width: (\d+)ch/);
  assert.ok(m, 'filter select min-width is defined in ch');
  assert.ok(Number(m[1]) >= 17, `filter select min-width ${m[1]}ch must fit "MERV 8 or unknown" (17 characters)`);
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
  const label = "t(row.targetMet ? 'targetMet' : 'targetMissed')";
  assert.ok(app.includes('targetFinalText(row)'));
  assert.ok(app.includes(label));
  // The screen table says it in one phrase; the print cell puts the label on its own line.
  assert.equal((app.match(/t\(row\.targetMet \? 'targetMet' : 'targetMissed'\)/g) || []).length, 2);
  assert.ok(app.includes("targetFinalValue(row) + ',', document.createElement('br'), t(row.targetMet ? 'targetMet' : 'targetMissed')"));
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
  assert.doesNotMatch(html, /demo-btn|optimize-btn|Show me|Recompute allocation/);
  assert.ok(html.includes('Full-campus grant round'));
  assert.ok(html.includes('Best single additions if more funding arrives'));
  assert.ok(!html.includes('Run smoke-day budget demo'));
  assert.ok(!html.includes('District planning round'));
  assert.ok(!html.includes('Run wildfire smoke demo'));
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

test('new and unnamed rooms use the localized default room name instead of hardcoded English', () => {
  const app = runtime['js/app.js'];
  assert.ok(!app.includes('`Room ${'), 'app.js must not hardcode English default room names');
  assert.ok(app.includes("'room.defaultName'"), 'app.js resolves the default room name through the dictionary');
  assert.ok(app.includes('defaultRoomName(scenario.rooms.length + 1)'), 'add-room uses the localized default name');
  assert.ok(app.includes('el.value.trim() || defaultRoomName(index + 1)'), 'remove-button aria fallback uses the localized default name');
  const I18n = require('../js/i18n.js');
  assert.equal(I18n.t('en', 'room.defaultName', { index: 9 }), 'Room 9');
  assert.equal(I18n.t('es', 'room.defaultName', { index: 9 }), 'Salón 9');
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
  assert.ok(/\.money-box \{[^}]*min-height: 52px/.test(css));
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

/* WCAG 1.4.11: control borders must reach 3:1 against the surfaces they sit on. */
const borderPairs = [
  ['rule-strong', 'field'], ['rule-strong', 'card'], ['rule-strong', 'paper'],
];
for (const [fg, bg] of borderPairs) {
  test(`control border ${fg} on ${bg} is at least 3 to 1 (WCAG 1.4.11)`, () => {
    assert.ok(tokens[fg] && tokens[bg], `${fg} ${bg} defined`);
    assert.ok(ratio(tokens[fg], tokens[bg]) >= 3.0, `${ratio(tokens[fg], tokens[bg]).toFixed(2)}`);
  });
}

/* Dark mode tokens must meet the same contrast bars as light mode. */
const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
const darkEnd = css.indexOf('}', css.indexOf('{', darkStart));
const darkCss = css.slice(darkStart, darkEnd);
const darkTokens = Object.fromEntries([...darkCss.matchAll(/--([a-z0-9_-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
for (const [fg, bg] of pairs) {
  test(`dark contrast ${fg} on ${bg} is at least 4.5 to 1`, () => {
    assert.ok(darkTokens[fg] && darkTokens[bg], `dark ${fg} ${bg} defined`);
    assert.ok(ratio(darkTokens[fg], darkTokens[bg]) >= 4.5, `${ratio(darkTokens[fg], darkTokens[bg]).toFixed(2)}`);
  });
}
for (const [fg, bg] of borderPairs) {
  test(`dark control border ${fg} on ${bg} is at least 3 to 1 (WCAG 1.4.11)`, () => {
    assert.ok(darkTokens[fg] && darkTokens[bg], `dark ${fg} ${bg} defined`);
    assert.ok(ratio(darkTokens[fg], darkTokens[bg]) >= 3.0, `${ratio(darkTokens[fg], darkTokens[bg]).toFixed(2)}`);
  });
}

/* The hazardous badge keeps a dark background in both themes, so its edge token
   must stay lighter than the badge and still clear 3:1 against the card surface. */
test('light-mode hazard badge edge clears 3 to 1 against its background and the card (WCAG 1.4.11)', () => {
  assert.ok(tokens['hazard-edge'] && tokens['hazard-bg'] && tokens.card, 'tokens defined');
  assert.ok(ratio(tokens['hazard-edge'], tokens['hazard-bg']) >= 3.0, `edge on badge background ${ratio(tokens['hazard-edge'], tokens['hazard-bg']).toFixed(2)}`);
  assert.ok(ratio(tokens['hazard-edge'], tokens.card) >= 3.0, `edge on card ${ratio(tokens['hazard-edge'], tokens.card).toFixed(2)}`);
});

test('dark-mode hazard badge edge clears 3 to 1 against its background and the card (WCAG 1.4.11)', () => {
  assert.ok(darkTokens['hazard-edge'] && darkTokens['hazard-bg'] && darkTokens.card, 'dark tokens defined');
  assert.ok(ratio(darkTokens['hazard-edge'], darkTokens['hazard-bg']) >= 3.0, `dark edge on badge background ${ratio(darkTokens['hazard-edge'], darkTokens['hazard-bg']).toFixed(2)}`);
  assert.ok(ratio(darkTokens['hazard-edge'], darkTokens.card) >= 3.0, `dark edge on card ${ratio(darkTokens['hazard-edge'], darkTokens.card).toFixed(2)}`);
});

/* The Remove button label uses --unhealthy-edge text on the --field background.
   It is bold 16px, which does not qualify as large text, so it needs 4.5:1. */
test('Remove button text --unhealthy-edge on --field is at least 4.5 to 1 in light mode', () => {
  assert.ok(tokens['unhealthy-edge'] && tokens.field, 'tokens defined');
  assert.ok(ratio(tokens['unhealthy-edge'], tokens.field) >= 4.5, `${ratio(tokens['unhealthy-edge'], tokens.field).toFixed(2)}`);
});

test('dark Remove button text --unhealthy-edge on --field is at least 4.5 to 1', () => {
  assert.ok(darkTokens['unhealthy-edge'] && darkTokens.field, 'dark tokens defined');
  const r = ratio(darkTokens['unhealthy-edge'], darkTokens.field);
  assert.ok(r >= 4.5, `dark Remove button contrast ${r.toFixed(2)} must be >= 4.5`);
});

/* WCAG 1.4.11: chart bar segments are meaningful graphical objects and need 3:1
   against the card surface in both themes. */
const barPairs = [['bar-merv', 'card'], ['bar-hepa', 'card'], ['bar-box', 'card']];
for (const [fg, bg] of barPairs) {
  test(`chart bar ${fg} on ${bg} is at least 3 to 1 in light mode (WCAG 1.4.11)`, () => {
    assert.ok(tokens[fg] && tokens[bg], `${fg} ${bg} defined`);
    assert.ok(ratio(tokens[fg], tokens[bg]) >= 3.0, `${ratio(tokens[fg], tokens[bg]).toFixed(2)}`);
  });
  test(`dark chart bar ${fg} on ${bg} is at least 3 to 1 (WCAG 1.4.11)`, () => {
    assert.ok(darkTokens[fg] && darkTokens[bg], `dark ${fg} ${bg} defined`);
    assert.ok(ratio(darkTokens[fg], darkTokens[bg]) >= 3.0, `${ratio(darkTokens[fg], darkTokens[bg]).toFixed(2)}`);
  });
}

test('service worker cache name is bumped to v2027-01-01-v15', () => {
  assert.ok(sw.includes("const CACHE_NAME = 'school-air-action-planner-v2027-01-01-v15'"), 'cache version bumped');
});

test('visible on-screen AI disclosure footer shows the verbatim disclosure and is hidden in print while print keeps its own', () => {
  // The screen footer sits inside the interactive .app div, after </main>, with the verbatim English disclosure.
  const appStart = html.indexOf('<div class="app" id="app">');
  const mainEnd = html.indexOf('</main>');
  const footerPos = html.indexOf('<footer class="app-footer no-print">');
  assert.ok(appStart > 0 && footerPos > mainEnd && mainEnd > appStart, 'screen footer sits inside .app after main');
  assert.ok(/<footer class="app-footer no-print">\s*<p lang="en" data-i18n="app\.aiDisclosure">AI coding tools wrote most of the code and tests\.<\/p>\s*<\/footer>/.test(html), 'screen footer carries the verbatim disclosure with lang="en"');
  // Print hides the footer two ways: the whole .app is hidden, and .no-print has an explicit rule.
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(/\.app \{ display: none !important; \}/.test(print), 'print hides the interactive app');
  assert.ok(/\.no-print \{ display: none !important; \}/.test(print), 'no-print is explicitly hidden in print');
  // The print sheet retains its own disclosure line so print stays strictly one page with no duplicate.
  assert.ok(html.includes('<p lang="en" data-i18n="print.aiDisclosure">AI coding tools wrote most of the code and tests.</p>'), 'print sheet keeps its own aiDisclosure line');
  // Screen footer has its own screen styles and stays visible on screen (not display:none outside print).
  assert.ok(/\.app-footer \{ margin-top: 28px; padding-top: 14px; border-top: 1px solid var\(--rule\); \}/.test(css), 'screen footer has visible screen styles');
  assert.ok(!/\.app-footer \{[^}]*display: none/.test(css.slice(0, css.indexOf('@media print'))), 'screen footer is not hidden on screen');
  // i18n parity: both languages carry the key with the verbatim English text, matching the print.aiDisclosure pattern.
  const I18n = require('../js/i18n.js');
  for (const lang of ['en', 'es']) {
    assert.equal(I18n.t(lang, 'app.aiDisclosure'), 'AI coding tools wrote most of the code and tests.', `${lang} app.aiDisclosure`);
    assert.equal(I18n.t(lang, 'print.aiDisclosure'), 'AI coding tools wrote most of the code and tests.', `${lang} print.aiDisclosure`);
  }
});

test('compact print sheet table text is at least 9pt for legibility', () => {
  const print = css.slice(css.indexOf('@media print'));
  const compact = Number((print.match(/\.sheet\[data-plan="compact"\] \.sheet-table \{ font-size: ([\d.]+)pt/) || [])[1]);
  assert.ok(compact >= 9, `compact print table ${compact}pt must be >= 9pt`);
});

test('filtration disclosure and share-link budget warning strings exist in both languages and state the accurate ASHRAE 52.2-2017 minimums', () => {
  const I18n = require('../js/i18n.js');
  for (const lang of ['en', 'es']) {
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS[lang], 'methods.filtration'), `${lang} methods.filtration`);
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS[lang], 'error.budgetShareLink'), `${lang} error.budgetShareLink`);
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS[lang], 'error.budgetShareLinkAdjusted'), `${lang} error.budgetShareLinkAdjusted`);
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS[lang], 'room.defaultName'), `${lang} room.defaultName`);
    const filtration = I18n.t(lang, 'methods.filtration');
    assert.ok(filtration.includes('ASHRAE'), `${lang} mentions ASHRAE`);
    assert.ok(filtration.includes('52.2-2017'), `${lang} cites the 2017 revision`);
    assert.ok(filtration.includes(lang === 'es' ? 'al menos el 50 por ciento' : 'at least 50 percent'), `${lang} states the MERV 13 E1 floor of at least 50 percent`);
    assert.ok(!/50\s+to\s+65|50\s+al\s+65|50-65/.test(filtration), `${lang} must not reintroduce the erroneous 50 to 65 percent claim`);
    // The default-fallback warning and the adjusted warning are distinct and truthful.
    assert.ok(I18n.t(lang, 'error.budgetShareLink').includes('1,500'), `${lang} default warning names the $1,500 default`);
    assert.ok(I18n.t(lang, 'error.budgetShareLinkAdjusted').includes('{amount}'), `${lang} adjusted warning names the actual amount`);
  }
  // The HTML methods section and print sheet both render the filtration disclosure.
  assert.ok((html.match(/data-i18n="methods\.filtration"/g) || []).length >= 2, 'filtration disclosure appears on screen and in print');
  // The static HTML fallback copy carries the corrected wording too.
  assert.ok(!/50 to 65 percent/.test(html), 'static HTML must not carry the erroneous 50 to 65 percent claim');
  assert.ok(html.includes('at least 50 percent'), 'static HTML states the E1 floor of at least 50 percent');
});

test('the five-year lifecycle cost card is rendered from the engine cost model', () => {
  assert.ok(html.includes('id="lifecycle-copy"'), 'lifecycle copy element exists');
  assert.ok(html.includes('data-i18n="lifecycle.heading"'), 'lifecycle heading is translated');
  assert.ok(runtime['js/app.js'].includes('Core.lifecycleCost5Year'), 'app uses the engine lifecycle model');
  assert.ok(runtime['js/core.js'].includes('function lifecycleCost5Year'), 'core exports lifecycleCost5Year');
});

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

test('print table uses fixed column proportions that add to one table width', () => {
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(/\.sheet-table \{[^}]*table-layout: fixed/.test(print));
  const widths = [...print.matchAll(/\.sheet-table th:nth-child\((\d)\) \{ width: ([\d.]+)%; \}/g)];
  assert.deepEqual(widths.map((m) => Number(m[1])), [1, 2, 3, 4, 5]);
  const total = widths.map((m) => Number(m[2])).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - 100) < 1e-9, `column widths sum to ${total}`);
  // The room name and the funded action carry the long text, so they take most of the width.
  const room = Number(widths[1][2]);
  const action = Number(widths[2][2]);
  const rank = Number(widths[0][2]);
  assert.ok(room > 35 && action > 20 && rank < 10, `room ${room}, action ${action}, rank ${rank}`);
});

test('long room names and long headers wrap inside their print cells instead of spilling over', () => {
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(/\.sheet-table th, \.sheet-table td \{[^}]*overflow-wrap: anywhere/.test(print));
  // The screen header rule is larger than the table text and forbids wrapping; fixed-width
  // print columns need the table's own text size and a wrap instead of a word broken mid-way.
  assert.ok(/\.sheet-table th \{[^}]*font-size: 1em; white-space: normal/.test(print));
});

test('a plan that funds more than four rooms prints on the compact sheet', () => {
  const app = runtime['js/app.js'];
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(app.includes('const COMPACT_PLAN_ROWS = 4;'));
  assert.ok(app.includes("if (funded.length > COMPACT_PLAN_ROWS) $('sheet').setAttribute('data-plan', 'compact');"));
  assert.ok(app.includes("else $('sheet').removeAttribute('data-plan');"));
  for (const rule of ['.sheet[data-plan="compact"] { font-size:', '.sheet[data-plan="compact"] .sheet-table { font-size:', '.sheet[data-plan="compact"] footer {']) {
    assert.ok(print.includes(rule), rule);
  }
  const compact = Number((print.match(/\.sheet\[data-plan="compact"\] \.sheet-table \{ font-size: ([\d.]+)pt/) || [])[1]);
  const standard = Number((print.match(/\n\s+\.sheet-table \{[^}]*font-size: ([\d.]+)pt/) || [])[1]);
  assert.ok(compact >= 9, `compact ${compact}pt must be at least 9pt for legibility`);
  assert.ok(standard >= 9, `standard ${standard}pt must be at least 9pt for legibility`);
});

test('the sheet, its sections and its footer avoid breaking inside on shorter plans', () => {
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(/\.sheet section \{[^}]*break-inside: avoid/.test(print));
  assert.ok(/\.sheet footer \{[^}]*break-inside: avoid/.test(print));
});

test('the unspent remainder is written to the screen summary and the print budget line', () => {
  const app = runtime['js/app.js'];
  assert.ok(html.indexOf('<strong id="m-cost">$0</strong>\n              <span id="m-remaining"></span>') > 0);
  assert.ok(app.includes("function remainderCopy(summary, budget)"));
  assert.ok(app.includes("t(summary.remaining > 0 ? 'summary.remaining' : 'summary.remainingNone'"));
  assert.ok(app.includes("$('m-remaining').textContent = remainderCopy(s, plan.scenario.budget);"));
  // Print states it in one short clause on the budget line so the line does not grow.
  assert.ok(app.includes("return summary.remaining > 0 ? t('print.unspent', { remaining: money(summary.remaining) }) : '';"));
  assert.ok(app.includes('printRemainder(s),'));
  // A zero budget shows no remainder sentence at all rather than a claim about zero dollars.
  assert.ok(app.includes('if (!(budget > 0)) return \'\';'));
});

test('the room inventory states its limit and answers a refused add instead of ignoring it', () => {
  const app = runtime['js/app.js'];
  assert.ok(html.includes('class="pm-error" id="rooms-limit" role="alert" tabindex="-1" hidden data-i18n="rooms.limit"'));
  assert.ok(html.includes('data-i18n="rooms.help">Edit the demonstration inventory or add rows for another wing. Up to 12 rooms can be entered.'));
  assert.ok(app.includes("$('rooms-limit').hidden = scenario.rooms.length < Core.MAX_ROOMS;"));
  assert.ok(app.includes('updateRoomLimit();'));
  assert.ok(app.includes('if (scenario.rooms.length >= Core.MAX_ROOMS) {\n        announceRoomLimit();\n        return;\n      }'));
  assert.ok(!app.includes('if (scenario.rooms.length >= Core.MAX_ROOMS) return;'), 'a refused add must not be a silent no-op');
});

test('selecting the Custom preset restores the radio that matches the loaded scenario', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes("if (event.target.value !== 'custom') applyPreset(event.target.value);\n        else syncPresetControls();"));
});

test('a share link that changes only the fragment is read back through hashchange', () => {
  const app = runtime['js/app.js'];
  const start = app.indexOf("window.addEventListener('hashchange'");
  assert.ok(start > 0);
  const handler = app.slice(start, app.indexOf('\n    });', start));
  assert.ok(handler.includes('Core.decodeScenarioHash(location.hash, shareRoomNameFallback)'));
  assert.ok(handler.includes('if (!decoded.scenario && !decoded.lang) return;'));
  assert.ok(handler.includes('if (decoded.scenario) scenario = decoded.scenario;'));
  assert.ok(handler.includes('renderNow({ syncControls: true })'));
});

test('skip link is a 44 px tall target', () => {
  assert.ok(/\.skip \{[^}]*min-height: 44px/.test(css));
});

test('stress-test quick buttons are at least 44 px touch targets', () => {
  assert.ok(/\.stress-quick-btn \{[^}]*min-width: 44px; min-height: 44px/.test(css));
});

test('stress-test chart bar colors meet WCAG 1.4.11 in light mode', () => {
  for (const [fg, bg] of [['stress-baseline', 'card'], ['stress-funded', 'card']]) {
    assert.ok(tokens[fg] && tokens[bg], `${fg} ${bg} defined`);
    assert.ok(ratio(tokens[fg], tokens[bg]) >= 3.0, `${fg} on ${bg}: ${ratio(tokens[fg], tokens[bg]).toFixed(2)}`);
  }
});

test('stress-test chart bar colors meet WCAG 1.4.11 in dark mode', () => {
  for (const [fg, bg] of [['stress-baseline', 'card'], ['stress-funded', 'card']]) {
    assert.ok(darkTokens[fg] && darkTokens[bg], `dark ${fg} ${bg} defined`);
    assert.ok(ratio(darkTokens[fg], darkTokens[bg]) >= 3.0, `dark ${fg} on ${bg}: ${ratio(darkTokens[fg], darkTokens[bg]).toFixed(2)}`);
  }
});

test('stress-test module is loaded as a classic deferred script before app.js', () => {
  const stressPos = html.indexOf('src="js/stress-test.js"');
  const appPos = html.indexOf('src="js/app.js"');
  const corePos = html.indexOf('src="js/core.js"');
  assert.ok(corePos > 0 && stressPos > corePos, 'stress-test.js loads after core.js');
  assert.ok(appPos > stressPos, 'stress-test.js loads before app.js');
  assert.ok(html.includes('<script src="js/stress-test.js" defer></script>'));
});

test('stress-test and equity sections exist in the page with translated headings', () => {
  assert.ok(html.includes('id="stress-heading"'));
  assert.ok(html.includes('data-i18n="stress.heading"'));
  assert.ok(html.includes('id="stress-chart"'));
  assert.ok(html.includes('id="stress-body"'));
  assert.ok(html.includes('id="stress-quick-row"'));
  assert.ok(html.includes('id="equity-heading"'));
  assert.ok(html.includes('data-i18n="equity.heading"'));
  assert.ok(html.includes('id="equity-list"'));
});

test('print sheet includes stress-test and equity line slots', () => {
  assert.ok(html.includes('id="s-stress-section"'));
  assert.ok(html.includes('id="s-stress-line"'));
  assert.ok(html.includes('id="s-equity-line"'));
});

test('app.js wires the stress-test module into rendering', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes('window.SchoolAirStressTest'));
  assert.ok(app.includes('StressTest.computeSmokeEscalation'));
  assert.ok(app.includes('StressTest.computeEquityCheck'));
  assert.ok(app.includes('renderStressTest(currentPlan)'));
  assert.ok(app.includes('renderPrintStress(plan)'));
});

test('stress-test print styles keep the compact sheet on one page', () => {
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(print.includes('.sheet-stress'));
  assert.ok(print.includes('.sheet[data-plan="compact"] .sheet-stress'));
});

test('memo-builder module is loaded as a classic deferred script before app.js', () => {
  const memoPos = html.indexOf('src="js/memo-builder.js"');
  const appPos = html.indexOf('src="js/app.js"');
  const corePos = html.indexOf('src="js/core.js"');
  const stressPos = html.indexOf('src="js/stress-test.js"');
  assert.ok(corePos > 0 && memoPos > corePos, 'memo-builder.js loads after core.js');
  assert.ok(memoPos > stressPos, 'memo-builder.js loads after stress-test.js');
  assert.ok(appPos > memoPos, 'memo-builder.js loads before app.js');
  assert.ok(html.includes('<script src="js/memo-builder.js" defer></script>'));
});

test('memo builder card exists in the page with translated heading and controls', () => {
  assert.ok(html.includes('id="memo-heading"'));
  assert.ok(html.includes('data-i18n="memo.heading"'));
  assert.ok(html.includes('id="memo-preview"'));
  assert.ok(html.includes('id="memo-copy-btn"'));
  assert.ok(html.includes('id="memo-csv-btn"'));
  assert.ok(html.includes('id="memo-empty"'));
  assert.ok(html.includes('id="memo-status"'));
  assert.ok(html.includes('data-i18n="memo.copyButton"'));
  assert.ok(html.includes('data-i18n="memo.downloadCsv"'));
});

test('app.js wires the memo-builder module into rendering and export', () => {
  const app = runtime['js/app.js'];
  assert.ok(app.includes('window.SchoolAirMemoBuilder'));
  assert.ok(app.includes('MemoBuilder.buildMemoText'));
  assert.ok(app.includes('MemoBuilder.buildProcurementCsv'));
  assert.ok(app.includes('renderMemoBuilder(currentPlan)'));
  assert.ok(app.includes('copyMemoToClipboard'));
  assert.ok(app.includes('downloadProcurementCsv'));
  assert.ok(app.includes("$('memo-copy-btn').addEventListener('click', copyMemoToClipboard)"));
  assert.ok(app.includes("$('memo-csv-btn').addEventListener('click', downloadProcurementCsv)"));
});

test('memo preview textarea is readonly and labelled', () => {
  assert.ok(/<textarea id="memo-preview" class="memo-preview" readonly/.test(html));
  assert.ok(html.includes('for="memo-preview"'));
});

test('memo builder CSS defines the preview textarea and action row', () => {
  assert.ok(/\.memo-preview \{[^}]*border: 1\.5px solid var\(--rule-strong\)/.test(css));
  assert.ok(/\.memo-actions \{[^}]*display: flex/.test(css));
});

test('headings stand alone and table controls reserve room for bilingual option text', () => {
  assert.doesNotMatch(html, /<\/h[1-3]>\s*<p class="help"/);
  assert.match(css, /\.room-table select \{ min-width: 24ch;/);
  assert.match(css, /select\[data-room-field="type"\] \{ min-width: 14ch;/);
});
