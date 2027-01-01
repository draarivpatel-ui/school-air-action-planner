'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');
const BudgetCurve = require('../js/budget-curve.js');
const I18n = require('../js/i18n.js');

test('buildSweepBudgets always includes zero, the fixed milestones and the cap', () => {
  const budgets = BudgetCurve.buildSweepBudgets(1500, null);
  assert.equal(budgets[0], 0);
  assert.ok(budgets.includes(500));
  assert.ok(budgets.includes(1000));
  assert.ok(budgets.includes(1500));
  assert.ok(budgets.includes(2500));
  assert.ok(budgets.includes(4000));
  assert.ok(budgets.includes(BudgetCurve.SWEEP_CAP));
  /* Sorted ascending with no duplicates. */
  for (let i = 1; i < budgets.length; i += 1) assert.ok(budgets[i] > budgets[i - 1], `strictly increasing at ${i}`);
});

test('buildSweepBudgets merges the active budget and cost-to-target when within cap', () => {
  const budgets = BudgetCurve.buildSweepBudgets(1750, 3200);
  assert.ok(budgets.includes(1750), 'active budget merged');
  assert.ok(budgets.includes(3200), 'cost-to-target merged');
  /* Out-of-cap values are excluded. */
  const capped = BudgetCurve.buildSweepBudgets(99999, 99999);
  assert.ok(!capped.includes(99999));
  assert.ok(capped.includes(BudgetCurve.SWEEP_CAP));
});

test('computeBudgetCurve returns points sorted by ascending budget starting at zero', () => {
  const scenario = Core.defaultScenario();
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  assert.ok(curve.points.length >= 6, `expected at least 6 points, got ${curve.points.length}`);
  assert.equal(curve.points[0].budget, 0);
  for (let i = 1; i < curve.points.length; i += 1) {
    assert.ok(curve.points[i].budget > curve.points[i - 1].budget, `ascending at ${i}`);
  }
  assert.deepEqual(curve.budgets, curve.points.map((p) => p.budget));
});

test('zero budget point funds nothing and yields zero benefit', () => {
  const scenario = Core.defaultScenario();
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  const zero = curve.points[0];
  assert.equal(zero.budget, 0);
  assert.equal(zero.spent, 0);
  assert.equal(zero.thresholdBenefit, 0);
  assert.equal(zero.fundedRooms, 0);
});

test('curve is monotonic: higher budget never yields strictly worse threshold benefit', () => {
  const scenario = Core.defaultScenario();
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  for (let i = 1; i < curve.points.length; i += 1) {
    assert.ok(
      curve.points[i].thresholdBenefit >= curve.points[i - 1].thresholdBenefit - 1e-9,
      `benefit dropped at budget ${curve.points[i].budget}: ${curve.points[i - 1].thresholdBenefit} -> ${curve.points[i].thresholdBenefit}`,
    );
  }
});

test('curve is monotonic for coverage percentage across the sweep', () => {
  const scenario = Core.defaultScenario();
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  for (let i = 1; i < curve.points.length; i += 1) {
    assert.ok(
      curve.points[i].finalCoveragePct >= curve.points[i - 1].finalCoveragePct - 1e-9,
      `coverage dropped at budget ${curve.points[i].budget}`,
    );
  }
});

test('curve point at the default $1,500 budget exactly matches planCampus', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 1500;
  const plan = Core.planCampus(scenario);
  const point = BudgetCurve.solveAtBudget(Core.sanitizeScenario(scenario), 1500);
  assert.equal(point.spent, plan.summary.spent);
  assert.equal(point.thresholdBenefit, plan.summary.thresholdBenefit);
  assert.equal(point.fundedRooms, plan.summary.fundedRooms);
  assert.equal(point.roomsAtTarget, plan.summary.roomsAtTarget);
  assert.ok(Math.abs(point.finalCoveragePct - plan.summary.finalCoveragePct) < 1e-9);
  assert.ok(Math.abs(point.exposureReductionPct - plan.summary.exposureReductionPct) < 1e-9);
});

test('curve point at an arbitrary active budget exactly matches planCampus', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 2750;
  scenario.outdoorPm25 = 38.2;
  const plan = Core.planCampus(scenario);
  const point = BudgetCurve.solveAtBudget(Core.sanitizeScenario(scenario), 2750);
  assert.equal(point.spent, plan.summary.spent);
  assert.equal(point.thresholdBenefit, plan.summary.thresholdBenefit);
  assert.equal(point.fundedRooms, plan.summary.fundedRooms);
});

test('every curve point matches an independent planCampus run at the same budget', () => {
  const scenario = Core.defaultScenario();
  const clean = Core.sanitizeScenario(scenario);
  const curve = BudgetCurve.computeBudgetCurve(clean);
  for (const pt of curve.points) {
    const plan = Core.planCampus({ ...clean, budget: pt.budget });
    assert.equal(pt.spent, plan.summary.spent, `spent at ${pt.budget}`);
    assert.equal(pt.thresholdBenefit, plan.summary.thresholdBenefit, `benefit at ${pt.budget}`);
    assert.equal(pt.fundedRooms, plan.summary.fundedRooms, `rooms at ${pt.budget}`);
  }
});

test('zero-room scenario yields a flat zero curve without crashing', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms = [{ name: 'Empty', type: 'classroom', areaSqFt: 900, ceilingFt: 10, students: 0, occupiedHours: 0, filtration: 'merv8' }];
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  assert.ok(curve.points.length > 0);
  for (const pt of curve.points) {
    assert.equal(pt.thresholdBenefit, 0, `benefit at ${pt.budget}`);
    assert.equal(pt.fundedRooms, 0, `rooms at ${pt.budget}`);
  }
});

test('invalid outdoor PM2.5 yields an empty curve', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 'not-a-number';
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  assert.equal(curve.points.length, 0);
  assert.equal(curve.kneeIndex, -1);
});

test('clear outdoor air yields a flat zero-benefit curve across all budgets', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 4;
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  assert.ok(curve.points.length > 0);
  for (const pt of curve.points) {
    assert.equal(pt.thresholdBenefit, 0, `benefit at ${pt.budget}`);
  }
});

test('knee index points at the steepest marginal gain per $1,000', () => {
  const scenario = Core.defaultScenario();
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  const flat = BudgetCurve.computeBudgetCurve({ ...Core.defaultScenario(), outdoorPm25: 0 });
  assert.equal(flat.kneeIndex, -1);
  assert.ok(curve.kneeIndex > 0, 'knee is never the zero-budget first point');
  assert.ok(curve.kneeIndex < curve.points.length, 'knee is within bounds');
  /* Verify no other step has a strictly larger marginal gain. */
  const kneeMarginal = BudgetCurve.marginalRoiPer1000(curve.points, curve.kneeIndex);
  for (let i = 1; i < curve.points.length; i += 1) {
    const m = BudgetCurve.marginalRoiPer1000(curve.points, i);
    assert.ok(m <= kneeMarginal + 1e-9, `step ${i} marginal ${m} exceeds knee ${kneeMarginal}`);
  }
});

test('marginalRoiPer1000 returns zero for the first point and out-of-range indices', () => {
  const scenario = Core.defaultScenario();
  const curve = BudgetCurve.computeBudgetCurve(scenario);
  assert.equal(BudgetCurve.marginalRoiPer1000(curve.points, 0), 0);
  assert.equal(BudgetCurve.marginalRoiPer1000(curve.points, -1), 0);
  assert.equal(BudgetCurve.marginalRoiPer1000(curve.points, curve.points.length), 0);
  assert.equal(BudgetCurve.marginalRoiPer1000(curve.points, 999), 0);
});

test('marginalRoiPer1000 computes the correct per-$1,000 gain for a known step', () => {
  const points = [
    { budget: 0, exposureReductionPct: 0 },
    { budget: 1000, exposureReductionPct: 50 },
    { budget: 2000, exposureReductionPct: 80 },
  ];
  assert.equal(BudgetCurve.marginalRoiPer1000(points, 1), 50);
  assert.equal(BudgetCurve.marginalRoiPer1000(points, 2), 30);
});

test('curve responds to cost case changes', () => {
  const scenario = Core.defaultScenario();
  scenario.costCase = 'high';
  const highCurve = BudgetCurve.computeBudgetCurve(scenario);
  scenario.costCase = 'low';
  const lowCurve = BudgetCurve.computeBudgetCurve(scenario);
  /* Low cost case should fund at least as many rooms at the same budget. */
  const highAt1500 = highCurve.points.find((p) => p.budget === 1500);
  const lowAt1500 = lowCurve.points.find((p) => p.budget === 1500);
  assert.ok(highAt1500 && lowAt1500);
  assert.ok(lowAt1500.fundedRooms >= highAt1500.fundedRooms);
});

test('curve determinism: identical input produces identical output', () => {
  const scenario = Core.defaultScenario();
  const a = BudgetCurve.computeBudgetCurve(scenario);
  const b = BudgetCurve.computeBudgetCurve(JSON.parse(JSON.stringify(scenario)));
  assert.deepEqual(a.points, b.points);
  assert.equal(a.kneeIndex, b.kneeIndex);
});

test('all curve i18n keys exist in both English and Spanish with matching placeholders', () => {
  const curveKeys = Object.keys(I18n.STRINGS.en).filter((k) => k.startsWith('curve.'));
  assert.ok(curveKeys.length >= 10, `expected at least 10 curve keys, got ${curveKeys.length}`);
  for (const key of curveKeys) {
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS.es, key), `es missing ${key}`);
    const enVars = [...I18n.STRINGS.en[key].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
    const esVars = [...I18n.STRINGS.es[key].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join('|');
    assert.equal(enVars, esVars, `placeholder mismatch ${key}`);
  }
});

test('curve readout strings produce valid output in both languages', () => {
  for (const lang of ['en', 'es']) {
    const first = I18n.t(lang, 'curve.readoutFirst', { budget: '$0', rooms: '0', reduction: '0.0' });
    assert.ok(first.length > 0 && !first.includes('{'), `${lang} readoutFirst resolves`);
    const step = I18n.t(lang, 'curve.readout', { budget: '$1,500', rooms: '4', reduction: '35.2', roi: '1,234' });
    assert.ok(step.length > 0 && !step.includes('{'), `${lang} readout resolves`);
    assert.ok(step.includes('1,500') || step.includes('1500'), `${lang} readout names the budget`);
  }
});

test('curve strings contain no em dash or en dash', () => {
  for (const lang of ['en', 'es']) {
    for (const [key, value] of Object.entries(I18n.STRINGS[lang])) {
      if (!key.startsWith('curve.')) continue;
      assert.ok(!value.includes(String.fromCharCode(0x2014)) && !value.includes(String.fromCharCode(0x2013)), `${lang} ${key} contains a dash`);
    }
  }
});

test('DEFAULT_MILESTONES are sorted, unique, non-negative integers within cap', () => {
  const m = BudgetCurve.DEFAULT_MILESTONES;
  for (let i = 0; i < m.length; i += 1) {
    assert.ok(Number.isInteger(m[i]) && m[i] >= 0, `milestone ${i} is a non-negative integer`);
    assert.ok(m[i] <= BudgetCurve.SWEEP_CAP, `milestone ${i} within cap`);
    if (i > 0) assert.ok(m[i] > m[i - 1], `milestone ${i} strictly increasing`);
  }
});

test('SWEEP_CAP is a positive integer above the largest default milestone', () => {
  assert.ok(Number.isInteger(BudgetCurve.SWEEP_CAP) && BudgetCurve.SWEEP_CAP > 0);
  assert.ok(BudgetCurve.SWEEP_CAP >= Math.max(...BudgetCurve.DEFAULT_MILESTONES));
});
