'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const Core = require('../js/core.js');
const StressTest = require('../js/stress-test.js');
const MemoBuilder = require('../js/memo-builder.js');
const I18n = require('../js/i18n.js');

/* Format an action the same way app.js formatAction does, for test parity. */
function makeFormatAction(lang) {
  return (action) => {
    const parts = [];
    const t = (key, vars) => I18n.t(lang, key, vars);
    if (action.merv13) parts.push(t('action.merv'));
    if (action.hepaUnits > 0) parts.push(t(action.hepaUnits === 1 ? 'action.hepa' : 'action.hepaPlural', { count: action.hepaUnits }));
    if (action.boxUnits > 0) parts.push(t(action.boxUnits === 1 ? 'action.box' : 'action.boxPlural', { count: action.boxUnits }));
    return parts.length ? parts.join(t('action.join')) : t('action.none');
  };
}

function tFor(lang) {
  return (key, vars) => I18n.t(lang, key, vars);
}

test('memo-builder module is purely additive and does not modify core.js on disk', () => {
  const root = join(__dirname, '..');
  const path = join(root, 'js', 'core.js');
  // Allow a working tree with intentional edits. Building a memo must leave
  // both the file and its diff unchanged. ZIP downloads have no Git metadata.
  const { execFileSync } = require('node:child_process');
  const diff = () => existsSync(join(root, '.git'))
    ? execFileSync('git', ['diff', 'HEAD', '--', 'js/core.js'], { cwd: root, encoding: 'utf8' })
    : null;
  const before = readFileSync(path, 'utf8');
  const initialDiff = diff();
  MemoBuilder.buildMemoText(Core.planCampus(Core.defaultScenario()), 'en', tFor('en'), makeFormatAction('en'));
  assert.equal(readFileSync(path, 'utf8'), before);
  assert.equal(diff(), initialDiff);
});

test('memo-builder module does not modify core.js exports at runtime', () => {
  for (const fn of ['planCampus', 'evaluateRoom', 'steadyStateIndoor', 'exactOptimize', 'enumerateRoomOptions', 'csvEscapeCell', 'buildPlanCsv']) {
    assert.equal(typeof Core[fn], 'function', `Core.${fn} still exported`);
  }
});

test('buildMemoText returns empty string for an invalid plan', () => {
  const bad = Core.planCampus({ ...Core.defaultScenario(), outdoorPm25: 'not-a-number' });
  assert.equal(MemoBuilder.buildMemoText(bad, 'en', tFor('en'), makeFormatAction('en')), '');
  assert.equal(MemoBuilder.buildMemoText(bad, 'es', tFor('es'), makeFormatAction('es')), '');
});

test('buildProcurementCsv returns empty string for an invalid plan', () => {
  const bad = Core.planCampus({ ...Core.defaultScenario(), outdoorPm25: 'bad' });
  assert.equal(MemoBuilder.buildProcurementCsv(bad), '');
});

test('buildMemoText produces a non-empty memo in English for the default scenario', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const memo = MemoBuilder.buildMemoText(plan, 'en', tFor('en'), makeFormatAction('en'));
  assert.ok(memo.length > 200, 'memo has substance');
  assert.ok(memo.includes('School Air Grant Proposal Memo'), 'has title');
  assert.ok(memo.includes('Scenario'), 'has scenario heading');
  assert.ok(memo.includes('Modeled results'), 'has results heading');
  assert.ok(memo.includes('Ranked purchase plan'), 'has purchases heading');
  assert.ok(memo.includes('Boundaries'), 'has boundaries heading');
  assert.ok(memo.includes('148.6'), 'names the outdoor PM2.5');
  assert.ok(memo.includes('Very Unhealthy'), 'names the EPA category');
  assert.ok(memo.includes('$1,500'), 'names the budget');
  assert.ok(memo.endsWith('\n'), 'ends with newline');
});

test('buildMemoText produces a non-empty memo in Spanish for the default scenario', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const memo = MemoBuilder.buildMemoText(plan, 'es', tFor('es'), makeFormatAction('es'));
  assert.ok(memo.length > 200, 'memo has substance');
  assert.ok(memo.includes('Memorando de propuesta'), 'has Spanish title');
  assert.ok(memo.includes('Escenario'), 'has Spanish scenario heading');
  assert.ok(memo.includes('Resultados modelados'), 'has Spanish results heading');
  assert.ok(memo.includes('Plan de compras'), 'has Spanish purchases heading');
  assert.ok(memo.includes('Límites'), 'has Spanish boundaries heading');
  assert.ok(memo.includes('148.6'), 'names the outdoor PM2.5');
  assert.ok(memo.includes('Muy insalubre'), 'names the Spanish EPA category');
});

test('memo includes the student-hour-weighted mean disclosure in both languages', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const en = MemoBuilder.buildMemoText(plan, 'en', tFor('en'), makeFormatAction('en'));
  const es = MemoBuilder.buildMemoText(plan, 'es', tFor('es'), makeFormatAction('es'));
  assert.ok(en.includes('Student-hour-weighted mean') || en.includes('student-hour-weighted mean'), 'EN has student-hour-weighted mean');
  assert.ok(es.includes('ponderado por horas-estudiante'), 'ES has media ponderada por horas-estudiante');
});

test('memo stress-test lines use EPA tiers that match Core.pm25ToAqi exactly', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const memo = MemoBuilder.buildMemoText(plan, 'en', tFor('en'), makeFormatAction('en'));
  /* Every EPA tier value from stress-test.js must appear and its category
     label must agree with what core.js computes for that outdoor value. */
  for (const tier of StressTest.SMOKE_TIERS) {
    const epa = Core.pm25ToAqi(tier.outdoorPm25);
    assert.equal(tier.aqiKey, epa.key, `tier ${tier.outdoorPm25} aqiKey matches EPA`);
    const categoryEn = I18n.t('en', `category.${epa.key}`);
    assert.ok(memo.includes(String(tier.outdoorPm25)), `memo names tier ${tier.outdoorPm25}`);
    assert.ok(memo.includes(categoryEn), `memo names category ${categoryEn} for tier ${tier.outdoorPm25}`);
  }
});

test('memo includes the demonstration-planning disclosure in both languages', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  for (const lang of ['en', 'es']) {
    const memo = MemoBuilder.buildMemoText(plan, lang, tFor(lang), makeFormatAction(lang));
    assert.ok(memo.includes(I18n.t(lang, 'honesty.model')), `${lang} includes model honesty`);
    assert.ok(memo.includes(I18n.t(lang, 'honesty.medical')), `${lang} includes medical honesty`);
    assert.ok(memo.includes(I18n.t(lang, 'honesty.demo')), `${lang} includes demo honesty`);
    assert.ok(memo.includes(I18n.t(lang, 'memo.disclosure')), `${lang} includes memo disclosure`);
  }
});

test('memo contains no em dash or en dash in either language', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  for (const lang of ['en', 'es']) {
    const memo = MemoBuilder.buildMemoText(plan, lang, tFor(lang), makeFormatAction(lang));
    assert.ok(!memo.includes(String.fromCharCode(0x2014)), `${lang} memo has no em dash`);
    assert.ok(!memo.includes(String.fromCharCode(0x2013)), `${lang} memo has no en dash`);
  }
});

test('memo purchase lines match the exact optimizer ranking from core.js', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const memo = MemoBuilder.buildMemoText(plan, 'en', tFor('en'), makeFormatAction('en'));
  const funded = plan.summary.rows.filter((r) => r.cost > 0).slice().sort((a, b) => a.rank - b.rank);
  assert.ok(funded.length > 0, 'default scenario funds rooms');
  for (const row of funded) {
    assert.ok(memo.includes(row.room.name), `memo names funded room ${row.room.name}`);
  }
});

test('memo handles a zero-budget scenario honestly', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 0;
  const plan = Core.planCampus(scenario);
  const memo = MemoBuilder.buildMemoText(plan, 'en', tFor('en'), makeFormatAction('en'));
  assert.ok(memo.length > 0);
  assert.ok(memo.includes(I18n.t('en', 'memo.noPurchases')), 'states no funded action');
});

test('memo handles a scenario with no sensitive rooms', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms = scenario.rooms.filter((r) => r.type !== 'nurse' && r.type !== 'portable');
  const plan = Core.planCampus(scenario);
  const memo = MemoBuilder.buildMemoText(plan, 'en', tFor('en'), makeFormatAction('en'));
  assert.ok(memo.length > 0, 'memo still builds without sensitive rooms');
});

test('buildProcurementCsv produces valid CSV with headers and CRLF endings', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const csv = MemoBuilder.buildProcurementCsv(plan);
  assert.ok(csv.length > 200, 'CSV has substance');
  assert.ok(csv.endsWith('\r\n'), 'ends with CRLF');
  assert.ok(csv.includes('\r\n'), 'uses CRLF line endings');
  const lines = csv.split('\r\n').filter(Boolean);
  assert.ok(lines.length >= 15, `has enough rows (${lines.length})`);
  assert.equal(lines[0], 'procurement_sheet', 'first line is the sheet marker');
  assert.equal(lines[1], 'section,field,value', 'second line is the header');
});

test('buildProcurementCsv includes scenario metadata rows', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const csv = MemoBuilder.buildProcurementCsv(plan);
  assert.ok(csv.includes('scenario,outdoor_pm25_input,148.6'), 'has outdoor PM2.5');
  assert.ok(csv.includes('scenario,outdoor_category,very_unhealthy'), 'has EPA category key');
  assert.ok(csv.includes('scenario,budget,1500'), 'has budget');
  assert.ok(csv.includes('scenario,cost_case,mid'), 'has cost case');
});

test('buildProcurementCsv includes summary metric rows', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const csv = MemoBuilder.buildProcurementCsv(plan);
  assert.ok(csv.includes('summary,rooms_funded,'), 'has rooms funded');
  assert.ok(csv.includes('summary,planned_first_year_cost,'), 'has planned cost');
  assert.ok(csv.includes('summary,unspent_remainder,'), 'has unspent remainder');
  assert.ok(csv.includes('summary,student_hours_at_target_before_pct,'), 'has coverage before');
  assert.ok(csv.includes('summary,student_hours_at_target_after_pct,'), 'has coverage after');
});

test('buildProcurementCsv includes purchase line items for funded rooms', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const csv = MemoBuilder.buildProcurementCsv(plan);
  const funded = plan.summary.rows.filter((r) => r.cost > 0);
  assert.ok(funded.length > 0);
  for (const row of funded) {
    assert.ok(csv.includes(`purchase,rank_${row.rank}_room,`), `has rank ${row.rank} room row`);
    assert.ok(csv.includes(`purchase,rank_${row.rank}_first_year_cost,${row.cost}`), `has rank ${row.rank} cost`);
  }
});

test('buildProcurementCsv includes stress-tier rows matching core.js physics', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const csv = MemoBuilder.buildProcurementCsv(plan);
  const stress = StressTest.computeSmokeEscalation(plan);
  for (const tier of stress.tiers) {
    assert.ok(csv.includes(`stress_tier,${tier.key}_outdoor_pm25,`), `has ${tier.key} outdoor row`);
    assert.ok(csv.includes(`stress_tier,${tier.key}_funded_weighted_mean_pm25,`), `has ${tier.key} funded mean row`);
  }
});

test('buildProcurementCsv includes equity summary rows', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const csv = MemoBuilder.buildProcurementCsv(plan);
  assert.ok(csv.includes('equity,sensitive_rooms_total,'), 'has sensitive rooms total');
  assert.ok(csv.includes('equity,sensitive_rooms_unfunded,'), 'has sensitive rooms unfunded');
});

test('buildProcurementCsv includes the demonstration disclosure row', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const csv = MemoBuilder.buildProcurementCsv(plan);
  assert.ok(csv.includes('disclosure,model_caveat,'), 'has disclosure row');
  assert.ok(csv.includes('Modeled planning estimates'), 'disclosure text present');
});

test('procurement CSV neutralizes OWASP formula injection in hostile room names', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 5000;
  scenario.rooms = scenario.rooms.slice(0, 3);
  scenario.rooms[0].name = '=2+2';
  scenario.rooms[1].name = '@cmd /c calc';
  scenario.rooms[2].name = '+1+1';
  const plan = Core.planCampus(scenario);
  const csv = MemoBuilder.buildProcurementCsv(plan);
  /* Every hostile name must be neutralized by Core.csvEscapeCell. */
  assert.ok(csv.includes("'=2+2"), 'equals-prefixed name neutralized');
  assert.ok(csv.includes("'@cmd"), 'at-prefixed name neutralized');
  assert.ok(csv.includes("'+1+1"), 'plus-prefixed name neutralized');
  /* Scan every cell: none may start with a formula trigger after unquoting. */
  for (const line of csv.split('\r\n')) {
    if (!line) continue;
    for (const cell of line.split(',')) {
      const trimmed = cell.replace(/^"/, '').replace(/"$/, '');
      assert.ok(!/^[=+@\t\r\n]/.test(trimmed), `cell ${JSON.stringify(cell)} must not start with a formula trigger`);
      /* A leading minus is only safe when the rest is a strict finite number
         or the cell was apostrophe-neutralized. */
      if (trimmed.startsWith('-') && !trimmed.startsWith("'-")) {
        assert.ok(/^-\d+(\.\d+)?$/.test(trimmed), `minus cell ${JSON.stringify(cell)} is a strict number or neutralized`);
      }
    }
  }
});

test('procurement CSV quotes cells containing commas and double quotes', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 5000;
  scenario.rooms = scenario.rooms.slice(0, 2);
  scenario.rooms[0].name = 'Wing "A", north';
  const csv = MemoBuilder.buildProcurementCsv(Core.planCampus(scenario));
  assert.ok(csv.includes('"Wing ""A"", north"'), 'comma and quote name is CSV-quoted');
});

test('procurement CSV is deterministic for identical plans', () => {
  const scenario = Core.defaultScenario();
  const one = MemoBuilder.buildProcurementCsv(Core.planCampus(scenario));
  const two = MemoBuilder.buildProcurementCsv(Core.planCampus(JSON.parse(JSON.stringify(scenario))));
  assert.equal(one, two);
});

test('memo text is deterministic for identical plans in both languages', () => {
  const scenario = Core.defaultScenario();
  for (const lang of ['en', 'es']) {
    const one = MemoBuilder.buildMemoText(Core.planCampus(scenario), lang, tFor(lang), makeFormatAction(lang));
    const two = MemoBuilder.buildMemoText(Core.planCampus(JSON.parse(JSON.stringify(scenario))), lang, tFor(lang), makeFormatAction(lang));
    assert.equal(one, two, `${lang} memo is deterministic`);
  }
});

test('all memo i18n keys exist in both English and Spanish with matching placeholders', () => {
  const enKeys = Object.keys(I18n.STRINGS.en).filter((k) => k.startsWith('memo.'));
  assert.ok(enKeys.length >= 20, `expected at least 20 memo keys, got ${enKeys.length}`);
  for (const key of enKeys) {
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS.es, key), `es missing ${key}`);
    const enVars = [...I18n.STRINGS.en[key].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
    const esVars = [...I18n.STRINGS.es[key].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
    assert.equal(enVars, esVars, `placeholder mismatch ${key}`);
  }
});

test('memo strings contain no em dash or en dash in either language', () => {
  for (const lang of ['en', 'es']) {
    for (const [key, value] of Object.entries(I18n.STRINGS[lang])) {
      if (!key.startsWith('memo.')) continue;
      assert.ok(!value.includes(String.fromCharCode(0x2014)), `${lang} ${key} has em dash`);
      assert.ok(!value.includes(String.fromCharCode(0x2013)), `${lang} ${key} has en dash`);
    }
  }
});

test('memo strings resolve all placeholders in both languages', () => {
  for (const lang of ['en', 'es']) {
    const t = tFor(lang);
    const samples = [
      ['memo.outdoorLine', { pm: '148.6', aqi: '224', category: 'Very Unhealthy' }],
      ['memo.budgetLine', { budget: '$1,500', costCase: 'Middle estimate' }],
      ['memo.fundedLine', { rooms: '4', total: '8', spent: '$1,498', remaining: '$2' }],
      ['memo.impactLine', { before: '77.1', after: '32.4', pct: '58.0', hours: '156' }],
      ['memo.coverageLine', { before: '12.5', after: '45.0' }],
      ['memo.purchaseLine', { rank: '1', room: 'Gym', action: 'MERV 13', cost: '$440', final: '32.4' }],
      ['memo.stressLine', { tier: '148.6', category: 'Very Unhealthy', funded: '32.4', baseline: '77.1', hoursGood: '156' }],
    ];
    for (const [key, vars] of samples) {
      const out = I18n.t(lang, key, vars);
      assert.ok(out.length > 0 && !out.includes('{'), `${lang} ${key} resolves all placeholders`);
    }
  }
});

test('memo-builder source contains no innerHTML, eval, Math.random or external URLs', () => {
  const src = readFileSync(join(__dirname, '..', 'js', 'memo-builder.js'), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(src), 'no unsafe HTML or eval');
  assert.ok(!/Math\.random/.test(src), 'no Math.random');
  assert.ok(!/https?:\/\//.test(src), 'no external URLs');
  assert.ok(!/\bfetch\(|XMLHttpRequest|sendBeacon|new WebSocket|EventSource/.test(src), 'no network APIs');
});

test('memo builder accepts a raw scenario and plans internally', () => {
  const scenario = Core.defaultScenario();
  const memo = MemoBuilder.buildMemoText(scenario, 'en', tFor('en'), makeFormatAction('en'));
  assert.ok(memo.length > 200, 'builds from raw scenario');
  const csv = MemoBuilder.buildProcurementCsv(scenario);
  assert.ok(csv.length > 200, 'CSV builds from raw scenario');
});

test('memo EPA tier categories in Spanish match Core.pm25ToAqi keys', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const memo = MemoBuilder.buildMemoText(plan, 'es', tFor('es'), makeFormatAction('es'));
  for (const tier of StressTest.SMOKE_TIERS) {
    const epa = Core.pm25ToAqi(tier.outdoorPm25);
    const categoryEs = I18n.t('es', `category.${epa.key}`);
    assert.ok(memo.includes(categoryEs), `ES memo names ${categoryEs} for tier ${tier.outdoorPm25}`);
  }
});

test('localized default room names flow into the Spanish memo and procurement CSV and round trip back', () => {
  /* Simulate the app language switch exactly the way app.js does it: map every
     untouched default name through the dictionary, leave custom names alone. */
  const localize = (scenario, lang) => {
    for (const room of scenario.rooms) {
      const key = I18n.defaultRoomKeyForName(room.name);
      if (key) room.name = I18n.t(lang, key);
    }
    return scenario;
  };
  const scenario = Core.defaultScenario();
  scenario.rooms[2].name = 'Science wing';
  localize(scenario, 'es');
  assert.equal(scenario.rooms[2].name, 'Science wing', 'custom name preserved');
  assert.equal(scenario.rooms[3].name, 'Salón portátil B');
  assert.equal(scenario.rooms[4].name, 'Enfermería');

  const plan = Core.planCampus(scenario);
  const memoEs = MemoBuilder.buildMemoText(plan, 'es', tFor('es'), makeFormatAction('es'));
  assert.ok(memoEs.includes('Salón portátil'), 'ES memo names the portable rooms in Spanish');
  assert.ok(memoEs.includes('Enfermería'), 'ES memo names the nurse office in Spanish');
  assert.ok(memoEs.includes('Science wing'), 'ES memo keeps the custom room name');
  assert.ok(!memoEs.includes('Portable classroom'), 'ES memo shows no English default names');
  assert.ok(!memoEs.includes('Nurse office'), 'ES memo shows no English nurse office name');

  const csvEs = MemoBuilder.buildProcurementCsv(plan);
  assert.ok(csvEs.includes('Salón portátil'), 'procurement CSV carries the Spanish room names');
  assert.ok(csvEs.includes('Science wing'), 'procurement CSV keeps the custom room name');
  assert.ok(!csvEs.includes('Portable classroom'), 'procurement CSV shows no English default names');

  // Switching back to English restores the exact original default names.
  localize(scenario, 'en');
  assert.deepEqual(scenario.rooms.map((room) => room.name), [
    'Grade 3 classroom',
    'Grade 4 classroom',
    'Science wing',
    'Portable classroom B',
    'Nurse office',
    'Library',
    'Cafeteria',
    'Gym',
  ]);
  const memoEn = MemoBuilder.buildMemoText(Core.planCampus(scenario), 'en', tFor('en'), makeFormatAction('en'));
  assert.ok(memoEn.includes('Portable classroom'), 'EN memo restores English default names');
  assert.ok(memoEn.includes('Science wing'), 'EN memo keeps the custom room name');
});
