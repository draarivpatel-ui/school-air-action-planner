'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');
const StressTest = require('../js/stress-test.js');
const EquitySensitivity = require('../js/equity-sensitivity.js');
const I18n = require('../js/i18n.js');

function close(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} not within ${epsilon} of ${expected}`);
}

/* Film #5 invariant pins. */

test('FILM5 PIN: default plan numbers are unchanged (148.6, 224, 1498, 4, 77.1, 32.4, 58.0%)', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  assert.equal(plan.inputValid, true);
  assert.equal(plan.scenario.outdoorPm25, 148.6);
  assert.equal(plan.outdoor.aqi, 224);
  assert.equal(plan.outdoor.key, 'very_unhealthy');
  assert.equal(plan.summary.spent, 1498);
  assert.equal(plan.summary.fundedRooms, 4);
  assert.equal(plan.summary.remaining, 2);
  assert.ok(plan.summary.fundedImpact);
  close(plan.summary.fundedImpact.weightedBaselinePm25, 77.1, 0.05);
  close(plan.summary.fundedImpact.weightedFinalPm25, 32.4, 0.05);
  close(plan.summary.fundedImpact.reductionPct, 58.0, 0.05);
  close(plan.summary.fundedImpact.studentHours, 808.0, 0.05);
  close(plan.summary.exposureReductionPct, 28.5, 0.05);
});

/* Weight sanitization. */

test('sanitizeWeight fails closed on hostile input', () => {
  assert.equal(EquitySensitivity.sanitizeWeight(null), 2.0);
  assert.equal(EquitySensitivity.sanitizeWeight(undefined), 2.0);
  assert.equal(EquitySensitivity.sanitizeWeight(NaN), 2.0);
  assert.equal(EquitySensitivity.sanitizeWeight(Infinity), 2.0);
  assert.equal(EquitySensitivity.sanitizeWeight(-Infinity), 2.0);
  assert.equal(EquitySensitivity.sanitizeWeight('abc'), 2.0);
  assert.equal(EquitySensitivity.sanitizeWeight(true), 2.0);
  assert.equal(EquitySensitivity.sanitizeWeight({}), 2.0);
  assert.equal(EquitySensitivity.sanitizeWeight(0), 1.0);
  assert.equal(EquitySensitivity.sanitizeWeight(-3), 1.0);
  assert.equal(EquitySensitivity.sanitizeWeight(100), 5.0);
  assert.equal(EquitySensitivity.sanitizeWeight(3.5), 3.5);
  assert.equal(EquitySensitivity.sanitizeWeight('2.5'), 2.5);
});

/* Sensitivity computation. */

test('computeEquitySensitivity returns null for invalid scenario', () => {
  assert.equal(EquitySensitivity.computeEquitySensitivity(null), null);
  assert.equal(EquitySensitivity.computeEquitySensitivity({ outdoorPm25: 'abc' }), null);
  assert.equal(EquitySensitivity.computeEquitySensitivity({ outdoorPm25: -1 }), null);
});

test('computeEquitySensitivity produces valid comparison for default scenario', () => {
  const result = EquitySensitivity.computeEquitySensitivity(Core.defaultScenario(), 2.0);
  assert.ok(result);
  assert.equal(result.inputValid, true);
  assert.equal(result.weight, 2.0);
  assert.ok(result.defaultPlan);
  assert.ok(result.weightedPlan);
  /* Default plan must match the Film #5 numbers exactly. */
  assert.equal(result.defaultPlan.spent, 1498);
  assert.equal(result.defaultPlan.fundedRooms, 4);
  assert.equal(result.defaultPlan.remaining, 2);
  /* Weighted plan is a separate computation; it may differ. */
  assert.equal(typeof result.weightedPlan.spent, 'number');
  assert.equal(typeof result.weightedPlan.fundedRooms, 'number');
  assert.ok(Array.isArray(result.changes));
  assert.equal(result.changedCount, result.changes.length);
});

test('computeEquitySensitivity at weight 1.0 produces zero changes', () => {
  const result = EquitySensitivity.computeEquitySensitivity(Core.defaultScenario(), 1.0);
  assert.ok(result);
  assert.equal(result.weight, 1.0);
  /* At weight 1.0 the weighted scenario is identical to the default. */
  assert.equal(result.changedCount, 0);
  assert.equal(result.defaultPlan.spent, result.weightedPlan.spent);
  assert.equal(result.defaultPlan.fundedRooms, result.weightedPlan.fundedRooms);
});

test('buildWeightedScenario only scales sensitive room students', () => {
  const scenario = Core.defaultScenario();
  const weighted = EquitySensitivity.buildWeightedScenario(scenario, 2.0);
  assert.equal(weighted.rooms.length, scenario.rooms.length);
  for (let i = 0; i < scenario.rooms.length; i += 1) {
    const orig = scenario.rooms[i];
    const w = weighted.rooms[i];
    if (EquitySensitivity.isSensitiveRoom(orig)) {
      assert.equal(w.students, Math.min(500, Math.round(orig.students * 2.0)), `${orig.name} scaled`);
    } else {
      assert.equal(w.students, orig.students, `${orig.name} unchanged`);
    }
    /* Non-student fields are always copied unchanged. */
    assert.equal(w.name, orig.name);
    assert.equal(w.type, orig.type);
    assert.equal(w.areaSqFt, orig.areaSqFt);
  }
  /* Original scenario is not mutated. */
  assert.equal(scenario.rooms[0].students, 24);
});

test('isSensitiveRoom matches StressTest.isSensitiveRoom', () => {
  const scenario = Core.defaultScenario();
  for (const room of scenario.rooms) {
    assert.equal(
      EquitySensitivity.isSensitiveRoom(room),
      StressTest.isSensitiveRoom(room),
      `${room.name} agreement`,
    );
  }
});

test('computeEquitySensitivity does not mutate the input scenario', () => {
  const scenario = Core.defaultScenario();
  const frozen = JSON.stringify(scenario);
  EquitySensitivity.computeEquitySensitivity(scenario, 3.0);
  assert.equal(JSON.stringify(scenario), frozen);
});

test('computeEquitySensitivity default plan matches direct planCampus call', () => {
  const scenario = Core.defaultScenario();
  const direct = Core.planCampus(scenario);
  const result = EquitySensitivity.computeEquitySensitivity(scenario, 2.0);
  assert.ok(result);
  assert.equal(result.defaultPlan.spent, direct.summary.spent);
  assert.equal(result.defaultPlan.fundedRooms, direct.summary.fundedRooms);
  assert.equal(result.defaultPlan.remaining, direct.summary.remaining);
});

/* Module purity. */

test('equity-sensitivity module does not modify core.js exports', () => {
  const before = Object.keys(Core).sort().join('|');
  EquitySensitivity.computeEquitySensitivity(Core.defaultScenario(), 2.0);
  const after = Object.keys(Core).sort().join('|');
  assert.equal(before, after);
});

/* i18n parity. */

test('all equitySens i18n keys exist in both English and Spanish with matching placeholders', () => {
  const keys = I18n.keys('en').filter((k) => k.startsWith('equitySens.'));
  assert.ok(keys.length > 0, 'at least one equitySens key exists');
  const esKeys = I18n.keys('es').filter((k) => k.startsWith('equitySens.'));
  assert.deepEqual(keys, esKeys);
  const vars = (text) => [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
  for (const key of keys) {
    assert.equal(vars(I18n.STRINGS.en[key]), vars(I18n.STRINGS.es[key]), `placeholder mismatch ${key}`);
  }
});

test('equitySens strings contain no em dash or en dash', () => {
  for (const lang of ['en', 'es']) {
    for (const key of I18n.keys(lang)) {
      if (!key.startsWith('equitySens.')) continue;
      const buf = Buffer.from(I18n.STRINGS[lang][key], 'utf8');
      assert.ok(!buf.includes(Buffer.from([0xe2, 0x80, 0x93])), `${lang}:${key} has no en dash`);
      assert.ok(!buf.includes(Buffer.from([0xe2, 0x80, 0x94])), `${lang}:${key} has no em dash`);
    }
  }
});

test('equitySens strings resolve placeholders in both languages', () => {
  for (const lang of ['en', 'es']) {
    const s1 = I18n.t(lang, 'equitySens.defaultSummary', { rooms: '4', spent: '$1,498', remaining: '$2' });
    assert.ok(!/\{[a-z]/.test(s1), `${lang} defaultSummary resolves`);
    const s2 = I18n.t(lang, 'equitySens.weightedHeading', { weight: '2.0' });
    assert.ok(!/\{[a-z]/.test(s2), `${lang} weightedHeading resolves`);
    const s3 = I18n.t(lang, 'equitySens.changeLine', {
      room: 'Nurse', defaultAction: 'none', defaultCost: '$0', weightedAction: 'HEPA', weightedCost: '$440',
    });
    assert.ok(!/\{[a-z]/.test(s3), `${lang} changeLine resolves`);
  }
});
