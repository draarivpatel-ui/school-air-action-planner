'use strict';

const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync, readdirSync, statSync } = require('node:fs');
const { join, extname } = require('node:path');

const ROOT = join(__dirname, '..');
const failures = [];
const notes = [];

function note(name) {
  notes.push(name);
  console.log(`PASS  ${name}`);
}

function fail(name, detail) {
  failures.push(`${name}${detail ? ` (${detail})` : ''}`);
  console.log(`FAIL  ${name}${detail ? ` (${detail})` : ''}`);
}

function check(name, fn) {
  try {
    const result = fn();
    if (result === false) fail(name);
    else note(name);
  } catch (error) {
    fail(name, error && error.message ? error.message : String(error));
  }
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules' || name === '.DS_Store') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

check('required project files exist', () => {
  for (const rel of ['index.html', 'styles.css', 'sw.js', '.nojekyll', 'README.md', 'docs/judge-brief.md', 'docs/starbridge-pitch.md', 'package.json', 'js/core.js', 'js/budget-curve.js', 'js/stress-test.js', 'js/smoke-day.js', 'js/memo-builder.js', 'js/tco-panel.js', 'js/equity-sensitivity.js', 'js/funding-explorer.js', 'js/i18n.js', 'js/app.js', 'scripts/check.js', 'scripts/run-tests.js']) {
    if (!existsSync(join(ROOT, rel))) throw new Error(`missing ${rel}`);
  }
  return true;
});

check('JavaScript parses in every project script and test', () => {
  const files = walk(ROOT).filter((p) => extname(p) === '.js' && !p.includes(`${join(ROOT, 'node_modules')}`));
  if (files.length < 5) throw new Error('too few JavaScript files found');
  for (const file of files) execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  return true;
});

check('HTML references resolve to local files', () => {
  const html = read('index.html');
  const refs = [...html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)].map((m) => m[1]).filter((x) => !x.startsWith('data:') && !x.startsWith('http'));
  if (!refs.includes('styles.css') || !refs.includes('js/app.js')) throw new Error('missing core references');
  for (const ref of refs) {
    if (ref.startsWith('/')) throw new Error(`absolute reference ${ref}`);
    if (!existsSync(join(ROOT, ref))) throw new Error(`missing ${ref}`);
  }
  return true;
});

check('HTML ids are unique', () => {
  const html = read('index.html');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  const dup = ids.filter((id) => seen.size === seen.add(id).size);
  if (dup.length) throw new Error(dup.join(', '));
  return true;
});

check('translation dictionaries have exact key and placeholder parity', () => {
  const I18n = require('../js/i18n.js');
  const en = I18n.keys('en');
  const es = I18n.keys('es');
  if (en.length !== es.length || en.some((key, i) => key !== es[i])) throw new Error('key mismatch');
  const vars = (text) => [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
  for (const key of en) {
    if (vars(I18n.STRINGS.en[key]) !== vars(I18n.STRINGS.es[key])) throw new Error(`placeholder mismatch ${key}`);
  }
  return true;
});

check('service worker precache list is complete and local', () => {
  const sw = read('sw.js');
  if (!sw.includes("cache: 'reload'")) throw new Error('cache reload missing');
  const list = (sw.match(/const ASSETS = \[([\s\S]*?)\];/) || [])[1] || '';
  const assets = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((a) => a !== './');
  for (const required of ['index.html', 'styles.css', 'js/core.js', 'js/budget-curve.js', 'js/stress-test.js', 'js/smoke-day.js', 'js/memo-builder.js', 'js/tco-panel.js', 'js/equity-sensitivity.js', 'js/funding-explorer.js', 'js/i18n.js', 'js/app.js']) {
    if (!assets.includes(required)) throw new Error(`missing precache ${required}`);
  }
  for (const asset of assets) if (!existsSync(join(ROOT, asset))) throw new Error(`missing asset ${asset}`);
  return true;
});

// The social preview tags name the first-party page address and preview image by absolute
// URL because link crawlers need one. The page itself never requests them.
const SOCIAL_URL_TAGS = /<meta\s+(?:property="og:(?:image|url)"|name="twitter:image")\s+content="https:\/\/aariv\.xyz\/school-air-action-planner(?:\/[^"]*)?">/g;

check('runtime assets contain no external URL beyond the SVG namespace and the first-party social preview address', () => {
  const allowed = new Set(['http://www.w3.org/2000/svg']);
  for (const rel of ['index.html', 'styles.css', 'sw.js', 'js/core.js', 'js/budget-curve.js', 'js/stress-test.js', 'js/smoke-day.js', 'js/memo-builder.js', 'js/tco-panel.js', 'js/equity-sensitivity.js', 'js/funding-explorer.js', 'js/i18n.js', 'js/app.js']) {
    const source = rel === 'index.html' ? read(rel).replace(SOCIAL_URL_TAGS, '') : read(rel);
    for (const m of source.matchAll(/https?:\/\/[^\s'")]+/g)) {
      if (!allowed.has(m[0])) throw new Error(`${rel}: ${m[0]}`);
    }
  }
  return true;
});

check('README and judge brief match the passing Node test count', () => {
  execFileSync(process.execPath, [join(ROOT, 'scripts/run-tests.js')], { stdio: 'pipe' });
});

check('package has no dependency or install step', () => {
  const pkg = JSON.parse(read('package.json'));
  if (pkg.dependencies || pkg.devDependencies || pkg.peerDependencies || pkg.optionalDependencies) throw new Error('dependency field present');
  if (!pkg.scripts || !pkg.scripts.test || !pkg.scripts.check) throw new Error('missing scripts');
  return true;
});

check('text files contain no em dash or en dash', () => {
  const exts = new Set(['.html', '.css', '.js', '.json', '.md', '.txt', '.yml', '.yaml', '']);
  for (const file of walk(ROOT).filter((p) => exts.has(extname(p)))) {
    const buf = readFileSync(file);
    if (buf.includes(Buffer.from([0xe2, 0x80, 0x93])) || buf.includes(Buffer.from([0xe2, 0x80, 0x94]))) throw new Error(file);
  }
  return true;
});

if (failures.length) {
  console.error(`CHECK FAILED  ${failures.length} failure(s), ${notes.length} passed`);
  process.exitCode = 1;
} else {
  console.log(`CHECK PASSED  ${notes.length} checks`);
}
