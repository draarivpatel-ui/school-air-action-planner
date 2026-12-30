'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');
const TcoPanel = require('../js/tco-panel.js');
const I18n = require('../js/i18n.js');

function close(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} not within ${epsilon} of ${expected}`);
}

/* Film #5 invariant pins: the default scenario numbers must be bit-identical. */

test('FILM5 PIN: default plan numbers are unchanged (148.6, 224, 1498, 4, 77.1, 32.4, 58.0%)', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  assert.equal(plan.inputValid, true);
  assert.equal(plan.scenario.outdoorPm25, 148.6);
  assert.equal(plan.outdoor.aqi, 224);
  assert.equal(plan.outdoor.key, 'very_unhealthy');
  assert.equal(plan.summary.spent, 1498);
  assert.equal(plan.summary.fundedRooms, 4);
  assert.equal(plan.summary.remaining, 2);
  assert.equal(plan.scenario.budget, 1500);
  assert.ok(plan.summary.fundedImpact);
  close(plan.summary.fundedImpact.weightedBaselinePm25, 77.1, 0.05);
  close(plan.summary.fundedImpact.weightedFinalPm25, 32.4, 0.05);
  close(plan.summary.fundedImpact.reductionPct, 58.0, 0.05);
  close(plan.summary.fundedImpact.studentHours, 808.0, 0.05);
  close(plan.summary.exposureReductionPct, 28.5, 0.05);
});

/* TCO module behavior. */

test('computePlanTco returns null for invalid plan', () => {
  assert.equal(TcoPanel.computePlanTco(null), null);
  assert.equal(TcoPanel.computePlanTco({ inputValid: false }), null);
  assert.equal(TcoPanel.computePlanTco({ inputValid: false, summary: null }), null);
});

test('computePlanTco returns null for invalid scenario input', () => {
  const bad = { ...Core.defaultScenario(), outdoorPm25: 'abc' };
  assert.equal(TcoPanel.computePlanTco(bad), null);
});

test('computePlanTco computes correct 5-year TCO for default plan', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const tco = TcoPanel.computePlanTco(plan);
  assert.ok(tco);
  assert.equal(tco.inputValid, true);
  assert.equal(tco.years, 5);
  assert.equal(tco.costCase, 'mid');
  assert.equal(tco.fundedRooms, 4);
  /* Year 1 total must equal the plan spent amount. */
  assert.equal(tco.firstYearTotal, plan.summary.spent);
  assert.equal(tco.firstYearTotal, 1498);
  /* campusYears[0] is year 1, campusYears[1..4] are recurring. */
  assert.equal(tco.campusYears.length, 5);
  assert.equal(tco.campusYears[0], 1498);
  /* Recurring annual must be consistent across years 2-5. */
  for (let y = 1; y < 5; y += 1) {
    assert.equal(tco.campusYears[y], tco.recurringAnnual);
  }
  /* Total TCO = year1 + 4 * recurring. */
  assert.equal(tco.totalTco, tco.firstYearTotal + tco.recurringAnnual * 4);
  /* totalTco must equal sum of campusYears. */
  assert.equal(tco.totalTco, tco.campusYears.reduce((a, b) => a + b, 0));
});

test('computePlanTco per-room rows sum to campus totals', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const tco = TcoPanel.computePlanTco(plan);
  assert.ok(tco);
  const roomYear1Sum = tco.rooms.reduce((acc, r) => acc + r.firstYear, 0);
  assert.equal(roomYear1Sum, tco.firstYearTotal);
  const roomTotalSum = tco.rooms.reduce((acc, r) => acc + r.total, 0);
  assert.equal(roomTotalSum, tco.totalTco);
  for (const room of tco.rooms) {
    assert.equal(room.yearCosts.length, 5);
    assert.equal(room.yearCosts[0], room.firstYear);
    for (let y = 1; y < 5; y += 1) {
      assert.equal(room.yearCosts[y], room.annual);
    }
    assert.equal(room.total, room.firstYear + room.annual * 4);
  }
});

test('computePlanTco respects custom year count', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const tco3 = TcoPanel.computePlanTco(plan, 3);
  assert.ok(tco3);
  assert.equal(tco3.years, 3);
  assert.equal(tco3.campusYears.length, 3);
  assert.equal(tco3.totalTco, tco3.firstYearTotal + tco3.recurringAnnual * 2);
  const tco1 = TcoPanel.computePlanTco(plan, 1);
  assert.ok(tco1);
  assert.equal(tco1.years, 1);
  assert.equal(tco1.totalTco, tco1.firstYearTotal);
  assert.equal(tco1.recurringAnnual, 0);
});

test('sanitizeYears fails closed on hostile input', () => {
  assert.equal(TcoPanel.sanitizeYears(null), 5);
  assert.equal(TcoPanel.sanitizeYears(undefined), 5);
  assert.equal(TcoPanel.sanitizeYears(NaN), 5);
  assert.equal(TcoPanel.sanitizeYears(Infinity), 5);
  assert.equal(TcoPanel.sanitizeYears(-Infinity), 5);
  assert.equal(TcoPanel.sanitizeYears('abc'), 5);
  assert.equal(TcoPanel.sanitizeYears(true), 5);
  assert.equal(TcoPanel.sanitizeYears({}), 5);
  assert.equal(TcoPanel.sanitizeYears(0), 1);
  assert.equal(TcoPanel.sanitizeYears(-5), 1);
  assert.equal(TcoPanel.sanitizeYears(100), 10);
  assert.equal(TcoPanel.sanitizeYears(3.7), 4);
  assert.equal(TcoPanel.sanitizeYears('3'), 3);
});

test('computePlanTco with zero budget produces empty rooms', () => {
  const scenario = { ...Core.defaultScenario(), budget: 0 };
  const plan = Core.planCampus(scenario);
  const tco = TcoPanel.computePlanTco(plan);
  assert.ok(tco);
  assert.equal(tco.rooms.length, 0);
  assert.equal(tco.firstYearTotal, 0);
  assert.equal(tco.totalTco, 0);
  assert.equal(tco.fundedRooms, 0);
});

test('computePlanTco works with raw scenario (not just pre-computed plan)', () => {
  const tco = TcoPanel.computePlanTco(Core.defaultScenario());
  assert.ok(tco);
  assert.equal(tco.firstYearTotal, 1498);
});

test('computePlanTco handles all three cost cases', () => {
  for (const costCase of ['low', 'mid', 'high']) {
    const scenario = { ...Core.defaultScenario(), costCase };
    const plan = Core.planCampus(scenario);
    const tco = TcoPanel.computePlanTco(plan);
    assert.ok(tco, `costCase ${costCase}`);
    assert.equal(tco.costCase, costCase);
    assert.equal(tco.firstYearTotal, plan.summary.spent);
  }
});

/* Module purity: TCO panel must not modify core.js exports. */

test('tco-panel module does not modify core.js exports', () => {
  const before = Object.keys(Core).sort().join('|');
  TcoPanel.computePlanTco(Core.defaultScenario());
  const after = Object.keys(Core).sort().join('|');
  assert.equal(before, after);
});

/* i18n parity for TCO keys. */

test('all tco i18n keys exist in both English and Spanish with matching placeholders', () => {
  const tcoKeys = I18n.keys('en').filter((k) => k.startsWith('tco.'));
  assert.ok(tcoKeys.length > 0, 'at least one tco key exists');
  const esKeys = I18n.keys('es').filter((k) => k.startsWith('tco.'));
  assert.deepEqual(tcoKeys, esKeys);
  const vars = (text) => [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
  for (const key of tcoKeys) {
    assert.equal(vars(I18n.STRINGS.en[key]), vars(I18n.STRINGS.es[key]), `placeholder mismatch ${key}`);
  }
});

test('tco strings contain no em dash or en dash', () => {
  for (const lang of ['en', 'es']) {
    for (const key of I18n.keys(lang)) {
      if (!key.startsWith('tco.')) continue;
      const buf = Buffer.from(I18n.STRINGS[lang][key], 'utf8');
      assert.ok(!buf.includes(Buffer.from([0xe2, 0x80, 0x93])), `${lang}:${key} has no en dash`);
      assert.ok(!buf.includes(Buffer.from([0xe2, 0x80, 0x94])), `${lang}:${key} has no em dash`);
    }
  }
});

test('tco strings resolve placeholders in both languages', () => {
  for (const lang of ['en', 'es']) {
    const line = I18n.t(lang, 'tco.campusLine', { first: '$1,498', annual: '$90', years: '5', total: '$1,858' });
    assert.ok(!/\{[a-z]/.test(line), `${lang} campusLine resolves`);
    const roomLine = I18n.t(lang, 'tco.roomLine', { room: 'Gym', action: 'HEPA', first: '$440', annual: '$90', total: '$800', years: '5' });
    assert.ok(!/\{[a-z]/.test(roomLine), `${lang} roomLine resolves`);
  }
});
