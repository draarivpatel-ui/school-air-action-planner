'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');
const FundingExplorer = require('../js/funding-explorer.js');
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

/* Extra budget sanitization. */

test('sanitizeExtraBudget fails closed on hostile input', () => {
  assert.equal(FundingExplorer.sanitizeExtraBudget(null), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(undefined), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(NaN), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(Infinity), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(-Infinity), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget('abc'), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(''), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget('  '), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(true), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget({}), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(-500), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(0), 0);
  assert.equal(FundingExplorer.sanitizeExtraBudget(500), 500);
  assert.equal(FundingExplorer.sanitizeExtraBudget('500'), 500);
  assert.equal(FundingExplorer.sanitizeExtraBudget(500.7), 501);
  assert.equal(FundingExplorer.sanitizeExtraBudget(999999), 100000);
});

/* Marginal funding computation. */

test('computeMarginalFunding returns null for invalid plan', () => {
  assert.equal(FundingExplorer.computeMarginalFunding(null, 500), null);
  assert.equal(FundingExplorer.computeMarginalFunding({ inputValid: false }, 500), null);
});

test('computeMarginalFunding with zero extra returns empty changes', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const result = FundingExplorer.computeMarginalFunding(plan, 0);
  assert.ok(result);
  assert.equal(result.inputValid, true);
  assert.equal(result.extraBudget, 0);
  assert.equal(result.changedCount, 0);
  assert.equal(result.changes.length, 0);
  assert.equal(result.additionalSpent, 0);
  assert.equal(result.currentSpent, 1498);
  assert.equal(result.expandedSpent, 1498);
});

test('computeMarginalFunding keeps the gains list separate from displaced purchases', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const result = FundingExplorer.computeMarginalFunding(plan, 500);
  assert.ok(result);
  assert.equal(result.inputValid, true);
  assert.equal(result.extraBudget, 500);
  assert.equal(result.currentBudget, 1500);
  assert.equal(result.expandedBudget, 2000);
  assert.equal(result.currentSpent, 1498);
  /* Every change must be a gain: newCost > previousCost or richer action. */
  for (const change of result.changes) {
    assert.ok(
      change.newCost > change.previousCost
      || (!change.previousAction.merv13 && change.newAction.merv13)
      || (change.newAction.hepaUnits || 0) > (change.previousAction.hepaUnits || 0)
      || (change.newAction.boxUnits || 0) > (change.previousAction.boxUnits || 0),
      `${change.roomName} is a gain`,
    );
    assert.ok(change.additionalCost > 0, `${change.roomName} has positive additional cost`);
  }
  /* Changes are sorted by additional cost ascending. */
  for (let i = 1; i < result.changes.length; i += 1) {
    assert.ok(result.changes[i].additionalCost >= result.changes[i - 1].additionalCost, 'sorted ascending');
  }
});

test('computeMarginalFunding expanded plan never exceeds expanded budget', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  for (const extra of [100, 500, 1000, 2500, 5000]) {
    const result = FundingExplorer.computeMarginalFunding(plan, extra);
    assert.ok(result, `extra ${extra}`);
    assert.ok(result.expandedSpent <= result.expandedBudget, `spent ${result.expandedSpent} <= budget ${result.expandedBudget}`);
  }
});

test('computeMarginalFunding does not mutate the input plan', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const frozen = JSON.stringify(plan.summary.rows.map((r) => ({ cost: r.cost, action: r.action })));
  FundingExplorer.computeMarginalFunding(plan, 1000);
  const after = JSON.stringify(plan.summary.rows.map((r) => ({ cost: r.cost, action: r.action })));
  assert.equal(after, frozen);
});

test('computeMarginalFunding works with raw scenario', () => {
  const result = FundingExplorer.computeMarginalFunding(Core.defaultScenario(), 500);
  assert.ok(result);
  assert.equal(result.currentSpent, 1498);
});

test('computeMarginalFunding caps expanded budget at MAX_BUDGET', () => {
  const scenario = { ...Core.defaultScenario(), budget: 99999 };
  const plan = Core.planCampus(scenario);
  const result = FundingExplorer.computeMarginalFunding(plan, 50000);
  assert.ok(result);
  assert.ok(result.expandedBudget <= Core.MAX_BUDGET);
});

test('diffPlans returns empty for identical plans', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const changes = FundingExplorer.diffPlans(plan, plan);
  assert.equal(changes.length, 0);
});

/* Module purity. */

test('funding-explorer module does not modify core.js exports', () => {
  const before = Object.keys(Core).sort().join('|');
  FundingExplorer.computeMarginalFunding(Core.defaultScenario(), 500);
  const after = Object.keys(Core).sort().join('|');
  assert.equal(before, after);
});

/* i18n parity. */

test('all funding i18n keys exist in both English and Spanish with matching placeholders', () => {
  const keys = I18n.keys('en').filter((k) => k.startsWith('funding.'));
  assert.ok(keys.length > 0, 'at least one funding key exists');
  const esKeys = I18n.keys('es').filter((k) => k.startsWith('funding.'));
  assert.deepEqual(keys, esKeys);
  const vars = (text) => [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
  for (const key of keys) {
    assert.equal(vars(I18n.STRINGS.en[key]), vars(I18n.STRINGS.es[key]), `placeholder mismatch ${key}`);
  }
});

test('funding strings contain no em dash or en dash', () => {
  for (const lang of ['en', 'es']) {
    for (const key of I18n.keys(lang)) {
      if (!key.startsWith('funding.')) continue;
      const buf = Buffer.from(I18n.STRINGS[lang][key], 'utf8');
      assert.ok(!buf.includes(Buffer.from([0xe2, 0x80, 0x93])), `${lang}:${key} has no en dash`);
      assert.ok(!buf.includes(Buffer.from([0xe2, 0x80, 0x94])), `${lang}:${key} has no em dash`);
    }
  }
});

test('funding strings resolve placeholders in both languages', () => {
  for (const lang of ['en', 'es']) {
    const s1 = I18n.t(lang, 'funding.summary', { amount: '$500', count: '2', spent: '$440', total: '$2,000' });
    assert.ok(!/\{[a-z]/.test(s1), `${lang} summary resolves`);
    const s2 = I18n.t(lang, 'funding.noChanges', { amount: '$500' });
    assert.ok(!/\{[a-z]/.test(s2), `${lang} noChanges resolves`);
    const s3 = I18n.t(lang, 'funding.changeLine', { room: 'Gym', action: 'HEPA', cost: '+$440', pm: '25.2 → 20.0' });
    assert.ok(!/\{[a-z]/.test(s3), `${lang} changeLine resolves`);
  }
});

test('new purchases and displaced purchases reconcile to the exact net spend', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  for (const extra of [0, 50, 90, 200, 500, 1000, Core.MAX_BUDGET]) {
    const result = FundingExplorer.computeMarginalFunding(plan, extra);
    const rows = [...result.changes, ...result.offsets];
    assert.equal(rows.length, result.changedCount);
    assert.equal(rows.reduce((sum, r) => sum + r.additionalCost, 0), result.additionalSpent);
    assert.equal(result.extraBudget, result.expandedBudget - plan.scenario.budget);
    assert.ok(result.offsets.every((r) => r.additionalCost <= 0));
    assert.ok(result.changes.every((r) => r.additionalCost > 0));
  }
  const demo = FundingExplorer.computeMarginalFunding(plan, 500);
  assert.equal(demo.additionalSpent, 483);
  assert.equal(demo.changes.length, 3);
  assert.deepEqual(demo.offsets.map((r) => r.additionalCost), [-274]);
  assert.ok(demo.offsets[0].newFinalPm25 > demo.offsets[0].previousFinalPm25);
});
