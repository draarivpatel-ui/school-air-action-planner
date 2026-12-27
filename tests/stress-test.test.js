'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');
const StressTest = require('../js/stress-test.js');
const I18n = require('../js/i18n.js');

function close(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} not within ${epsilon} of ${expected}`);
}

test('SMOKE_TIERS match the four EPA 2024 escalation levels in ascending order', () => {
  assert.equal(StressTest.SMOKE_TIERS.length, 4);
  assert.deepEqual(StressTest.SMOKE_TIERS.map((t) => t.outdoorPm25), [35.5, 55.5, 125.5, 148.6]);
  assert.deepEqual(StressTest.SMOKE_TIERS.map((t) => t.key), ['moderate', 'usg', 'unhealthy', 'very_unhealthy']);
  for (let i = 1; i < StressTest.SMOKE_TIERS.length; i += 1) {
    assert.ok(StressTest.SMOKE_TIERS[i].outdoorPm25 > StressTest.SMOKE_TIERS[i - 1].outdoorPm25);
  }
});

test('computeSmokeEscalation returns all four tiers for a valid plan', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const result = StressTest.computeSmokeEscalation(plan);
  assert.equal(result.inputValid, true);
  assert.equal(result.tiers.length, 4);
  for (const tier of result.tiers) {
    assert.ok(Number.isFinite(tier.baselineMeanPm25));
    assert.ok(Number.isFinite(tier.fundedMeanPm25));
    assert.ok(tier.totalStudentHours > 0);
    assert.equal(tier.rooms.length, plan.roomEvals.length);
  }
});

test('computeSmokeEscalation matches core.js evaluateRoom to floating-point precision at every tier', () => {
  const scenario = Core.defaultScenario();
  const plan = Core.planCampus(scenario);
  const result = StressTest.computeSmokeEscalation(plan);
  for (const tier of result.tiers) {
    for (let i = 0; i < plan.roomEvals.length; i += 1) {
      const room = plan.roomEvals[i].room;
      const action = plan.optimized.selections[i].action;
      const expectedBaseline = Core.evaluateRoom(room, tier.outdoorPm25, { merv13: false, hepaUnits: 0, boxUnits: 0 });
      const expectedFunded = Core.evaluateRoom(room, tier.outdoorPm25, action);
      const row = tier.rooms[i];
      close(row.baselinePm25, expectedBaseline.indoorPm25, 1e-12);
      close(row.fundedPm25, expectedFunded.indoorPm25, 1e-12);
    }
  }
});

test('funded mean PM2.5 never exceeds baseline mean PM2.5 at any tier', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const result = StressTest.computeSmokeEscalation(plan);
  for (const tier of result.tiers) {
    assert.ok(
      tier.fundedMeanPm25 <= tier.baselineMeanPm25 + 1e-9,
      `tier ${tier.key}: funded ${tier.fundedMeanPm25} > baseline ${tier.baselineMeanPm25}`,
    );
  }
});

test('indoor PM2.5 is monotonic: higher outdoor PM2.5 yields higher indoor PM2.5 per room', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const result = StressTest.computeSmokeEscalation(plan);
  for (let r = 0; r < plan.roomEvals.length; r += 1) {
    for (let t = 1; t < result.tiers.length; t += 1) {
      const prev = result.tiers[t - 1].rooms[r];
      const curr = result.tiers[t].rooms[r];
      assert.ok(curr.baselinePm25 >= prev.baselinePm25 - 1e-9, `baseline room ${r} tier ${t}`);
      assert.ok(curr.fundedPm25 >= prev.fundedPm25 - 1e-9, `funded room ${r} tier ${t}`);
    }
  }
});

test('funded indoor PM2.5 never exceeds baseline indoor PM2.5 in any room at any tier', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const result = StressTest.computeSmokeEscalation(plan);
  for (const tier of result.tiers) {
    for (const row of tier.rooms) {
      assert.ok(
        row.fundedPm25 <= row.baselinePm25 + 1e-9,
        `${row.room.name} tier ${tier.key}: funded ${row.fundedPm25} > baseline ${row.baselinePm25}`,
      );
    }
  }
});

test('funded student-hours at or below 9.0 never decrease relative to baseline', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const result = StressTest.computeSmokeEscalation(plan);
  for (const tier of result.tiers) {
    assert.ok(tier.fundedHoursAtGood >= tier.baselineHoursAtGood - 1e-9, `tier ${tier.key}`);
    assert.ok(tier.fundedHoursAtModerate >= tier.baselineHoursAtModerate - 1e-9, `tier ${tier.key}`);
  }
});

test('computeSmokeEscalation handles invalid input gracefully', () => {
  const bad = Core.planCampus({ ...Core.defaultScenario(), outdoorPm25: 'not-a-number' });
  const result = StressTest.computeSmokeEscalation(bad);
  assert.equal(result.inputValid, false);
  assert.equal(result.tiers.length, 0);
});

test('computeSmokeEscalation accepts a raw scenario and plans internally', () => {
  const scenario = Core.defaultScenario();
  const result = StressTest.computeSmokeEscalation(scenario);
  assert.equal(result.inputValid, true);
  assert.equal(result.tiers.length, 4);
});

test('isSensitiveRoom flags nurse and portable rooms only', () => {
  assert.equal(StressTest.isSensitiveRoom({ type: 'nurse' }), true);
  assert.equal(StressTest.isSensitiveRoom({ type: 'portable' }), true);
  assert.equal(StressTest.isSensitiveRoom({ type: 'classroom' }), false);
  assert.equal(StressTest.isSensitiveRoom({ type: 'library' }), false);
  assert.equal(StressTest.isSensitiveRoom({ type: 'gym' }), false);
});

test('computeEquityCheck lists every nurse and portable room in the default scenario', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const result = StressTest.computeEquityCheck(plan);
  assert.equal(result.inputValid, true);
  assert.equal(result.unweightedNote, true);
  const names = result.rooms.map((r) => r.room.name);
  assert.ok(names.includes('Nurse office'));
  assert.ok(names.includes('Portable classroom A'));
  assert.ok(names.includes('Portable classroom B'));
  assert.equal(result.rooms.length, 3);
});

test('computeEquityCheck marks funded rooms with covered status and no marginal', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 100000;
  const plan = Core.planCampus(scenario);
  const result = StressTest.computeEquityCheck(plan);
  assert.equal(result.unfundedCount, 0);
  for (const entry of result.rooms) {
    assert.equal(entry.funded, true, `${entry.room.name} should be funded`);
    assert.equal(entry.marginal, null);
    assert.ok(entry.currentCost > 0);
  }
});

test('computeEquityCheck flags unfunded sensitive rooms with exact marginal cost from core.js', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 0;
  const plan = Core.planCampus(scenario);
  const result = StressTest.computeEquityCheck(plan);
  assert.ok(result.unfundedCount > 0, 'zero budget leaves sensitive rooms unfunded');
  for (const entry of result.rooms) {
    assert.equal(entry.funded, false);
    if (entry.marginal) {
      /* Verify the marginal cost matches a direct core.js cost computation. */
      const roomEval = plan.roomEvals.find((re) => re.room === entry.room);
      assert.ok(roomEval, 'roomEval found');
      const opt = roomEval.options.find((o) => o.key === entry.marginal.key);
      assert.ok(opt, 'option found');
      assert.equal(entry.marginal.cost, opt.costs.firstYear[scenario.costCase]);
      /* Verify the PM2.5 reduction matches core.js evaluateRoom. */
      const currentFinal = Core.evaluateRoom(entry.room, scenario.outdoorPm25, entry.currentAction);
      const newFinal = Core.evaluateRoom(entry.room, scenario.outdoorPm25, entry.marginal.action);
      close(entry.marginal.currentPm25, currentFinal.indoorPm25, 1e-12);
      close(entry.marginal.finalPm25, newFinal.indoorPm25, 1e-12);
      close(entry.marginal.reductionPm25, currentFinal.indoorPm25 - newFinal.indoorPm25, 1e-12);
      assert.ok(entry.marginal.reductionPm25 > 0);
    }
  }
});

test('cheapestEffectiveIntervention picks the lowest-cost effective option', () => {
  const scenario = Core.defaultScenario();
  const plan = Core.planCampus(scenario);
  const roomEval = plan.roomEvals[0];
  const empty = { merv13: false, hepaUnits: 0, boxUnits: 0 };
  const best = StressTest.cheapestEffectiveIntervention(roomEval, empty, plan.scenario);
  assert.ok(best, 'an effective intervention exists');
  /* No other effective option is cheaper. */
  const currentFinal = Core.evaluateRoom(roomEval.room, scenario.outdoorPm25, empty);
  for (const opt of roomEval.options) {
    if (opt.valueScaled <= 0) continue;
    const cost = opt.costs.firstYear[scenario.costCase];
    if (cost <= 0) continue;
    if (!(opt.final.indoorPm25 < currentFinal.indoorPm25 - 1e-9)) continue;
    assert.ok(cost >= best.cost, `option ${opt.key} at ${cost} undercuts best ${best.cost}`);
  }
});

test('cheapestEffectiveIntervention returns null when no effective option exists', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 0;
  const plan = Core.planCampus(scenario);
  const roomEval = plan.roomEvals[0];
  const empty = { merv13: false, hepaUnits: 0, boxUnits: 0 };
  const best = StressTest.cheapestEffectiveIntervention(roomEval, empty, plan.scenario);
  assert.equal(best, null);
});

test('computeEquityCheck handles invalid input gracefully', () => {
  const bad = Core.planCampus({ ...Core.defaultScenario(), outdoorPm25: 'bad' });
  const result = StressTest.computeEquityCheck(bad);
  assert.equal(result.inputValid, false);
  assert.equal(result.rooms.length, 0);
});

test('computeEquityCheck reports zero sensitive rooms when none exist', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms = scenario.rooms.filter((r) => r.type !== 'nurse' && r.type !== 'portable');
  const plan = Core.planCampus(scenario);
  const result = StressTest.computeEquityCheck(plan);
  assert.equal(result.inputValid, true);
  assert.equal(result.rooms.length, 0);
});

test('all stress and equity i18n keys exist in both English and Spanish with matching placeholders', () => {
  const prefixes = ['stress.', 'equity.'];
  for (const prefix of prefixes) {
    const keys = Object.keys(I18n.STRINGS.en).filter((k) => k.startsWith(prefix));
    assert.ok(keys.length >= 5, `expected at least 5 ${prefix} keys, got ${keys.length}`);
    for (const key of keys) {
      assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS.es, key), `es missing ${key}`);
      const enVars = [...I18n.STRINGS.en[key].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
      const esVars = [...I18n.STRINGS.es[key].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
      assert.equal(enVars, esVars, `placeholder mismatch ${key}`);
    }
  }
});

test('stress and equity strings contain no em dash or en dash', () => {
  for (const lang of ['en', 'es']) {
    for (const [key, value] of Object.entries(I18n.STRINGS[lang])) {
      if (!key.startsWith('stress.') && !key.startsWith('equity.')) continue;
      assert.ok(!value.includes(String.fromCharCode(0x2014)) && !value.includes(String.fromCharCode(0x2013)), `${lang} ${key} contains a dash`);
    }
  }
});

test('stress print line resolves placeholders in both languages', () => {
  for (const lang of ['en', 'es']) {
    const out = I18n.t(lang, 'stress.printLine', { funded: '32.4', baseline: '77.1', hoursGood: '156' });
    assert.ok(out.length > 0 && !out.includes('{'), `${lang} stress.printLine resolves`);
  }
});

test('equity strings resolve placeholders in both languages', () => {
  for (const lang of ['en', 'es']) {
    const covered = I18n.t(lang, 'equity.covered', { room: 'Nurse office', cost: '$440' });
    assert.ok(covered.includes('Nurse office') && !covered.includes('{'), `${lang} equity.covered`);
    const unfunded = I18n.t(lang, 'equity.unfunded', { room: 'Portable A', action: 'MERV 13', cost: '$272', reduction: '12.3' });
    assert.ok(unfunded.includes('Portable A') && !unfunded.includes('{'), `${lang} equity.unfunded`);
    const printLine = I18n.t(lang, 'equity.printLine', { unfunded: '2', total: '3' });
    assert.ok(!printLine.includes('{'), `${lang} equity.printLine`);
  }
});

test('evaluateTierAtOutdoor holds the plan action fixed and varies only outdoor PM2.5', () => {
  const scenario = Core.defaultScenario();
  const plan = Core.planCampus(scenario);
  const rowsLow = StressTest.evaluateTierAtOutdoor(plan, 35.5);
  const rowsHigh = StressTest.evaluateTierAtOutdoor(plan, 148.6);
  assert.equal(rowsLow.length, rowsHigh.length);
  for (let i = 0; i < rowsLow.length; i += 1) {
    /* Same room, same action, different outdoor value. */
    assert.equal(rowsLow[i].room, rowsHigh[i].room);
    assert.deepEqual(rowsLow[i].action, rowsHigh[i].action);
    assert.ok(rowsHigh[i].fundedPm25 >= rowsLow[i].fundedPm25 - 1e-9);
  }
});

test('stress-test module does not modify core.js exports', () => {
  /* The module must be purely additive. Verify core still exports its original API. */
  for (const fn of ['planCampus', 'evaluateRoom', 'steadyStateIndoor', 'exactOptimize', 'enumerateRoomOptions']) {
    assert.equal(typeof Core[fn], 'function', `Core.${fn} still exported`);
  }
});
