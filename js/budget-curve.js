'use strict';

/* School Air Action Planner budget sensitivity curve. Runs the exact DP knapsack
   solver from core.js across a deterministic sweep of grant budgets so the app can
   chart how campus outcomes change per dollar. UMD so the same code runs in a
   browser from file:// and in node --test without a build step. This module is
   purely additive: it never modifies the core physics or optimizer math. */
(function attachBudgetCurve(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.SchoolAirBudgetCurve = factory(root.SchoolAirCore);
}(typeof globalThis !== 'undefined' ? globalThis : self, function buildBudgetCurve(Core) {
  /* Default milestone budgets for the quick-apply buttons and the curve sweep.
     The active budget and the exact cost-to-target are merged in by the caller
     when they differ from these fixed stops. */
  const DEFAULT_MILESTONES = Object.freeze([0, 500, 1000, 1500, 2500, 4000]);

  /* Upper cap for the sweep. Matches the district full-campus preset budget and
     stays well below MAX_BUDGET so the chart x-axis remains readable. */
  const SWEEP_CAP = 6000;

  /* Build a clean deterministic sorted set of sweep budgets. Always includes 0,
     the fixed milestones, the active budget, and the cost-to-target when it is
     achievable and within the cap. Duplicates are removed. */
  function buildSweepBudgets(activeBudget, costToTarget) {
    const set = new Set(DEFAULT_MILESTONES);
    const active = Math.round(Number(activeBudget));
    if (Number.isFinite(active) && active >= 0 && active <= SWEEP_CAP) set.add(active);
    if (Number.isFinite(costToTarget) && costToTarget > 0 && costToTarget <= SWEEP_CAP) {
      set.add(Math.round(costToTarget));
    }
    set.add(SWEEP_CAP);
    return [...set].filter((b) => Number.isInteger(b) && b >= 0 && b <= SWEEP_CAP).sort((a, b) => a - b);
  }

  /* Run the exact optimizer at one budget and return the curve point. Reuses
     planCampus so the numbers always match what the rest of the app shows. */
  function solveAtBudget(scenario, budget) {
    const probe = { ...scenario, budget };
    const plan = Core.planCampus(probe);
    if (!plan.inputValid || !plan.summary) {
      return {
        budget,
        spent: 0,
        thresholdBenefit: 0,
        exposureReductionPct: 0,
        finalCoveragePct: 0,
        fundedRooms: 0,
        roomsAtTarget: 0,
        totalStudentHours: 0,
      };
    }
    const s = plan.summary;
    return {
      budget,
      spent: s.spent,
      thresholdBenefit: s.thresholdBenefit,
      exposureReductionPct: s.exposureReductionPct,
      finalCoveragePct: s.finalCoveragePct,
      fundedRooms: s.fundedRooms,
      roomsAtTarget: s.roomsAtTarget,
      totalStudentHours: s.totalStudentHours,
    };
  }

  /* Compute the full budget sensitivity curve for a scenario. Returns an array
     of points sorted by ascending budget, plus the index of the knee point (the
     step with the steepest marginal threshold-benefit gain per $1,000). */
  function computeBudgetCurve(rawScenario) {
    const scenario = Core.sanitizeScenario(rawScenario);
    if (!Core.sanitizePm25(scenario.outdoorPm25).valid) {
      return { points: [], kneeIndex: -1, budgets: [] };
    }
    /* First pass at the active budget to learn the cost-to-target, then build
       the sweep set and solve every stop exactly. */
    const activePlan = Core.planCampus(scenario);
    const costToTarget = activePlan.inputValid && activePlan.summary ? activePlan.summary.costToTarget : null;
    const budgets = buildSweepBudgets(scenario.budget, costToTarget);
    const points = budgets.map((b) => solveAtBudget(scenario, b));

    /* Knee: the step from the previous point with the largest marginal gain in
       threshold benefit per $1,000 of additional budget. The first point (budget
       0) has no predecessor and is never the knee. */
    let kneeIndex = -1;
    let bestMarginal = -1;
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      const deltaBudget = curr.budget - prev.budget;
      if (deltaBudget <= 0) continue;
      const deltaBenefit = curr.thresholdBenefit - prev.thresholdBenefit;
      const marginalPer1000 = (deltaBenefit / deltaBudget) * 1000;
      if (marginalPer1000 > bestMarginal) {
        bestMarginal = marginalPer1000;
        kneeIndex = i;
      }
    }
    return { points, kneeIndex, budgets };
  }

  /* Marginal ROI per $1,000 for the step ending at points[index], relative to
     the previous point. Returns 0 for the first point or a zero-width step. */
  function marginalRoiPer1000(points, index) {
    if (index <= 0 || index >= points.length) return 0;
    const prev = points[index - 1];
    const curr = points[index];
    const deltaBudget = curr.budget - prev.budget;
    if (deltaBudget <= 0) return 0;
    return ((curr.thresholdBenefit - prev.thresholdBenefit) / deltaBudget) * 1000;
  }

  return {
    DEFAULT_MILESTONES,
    SWEEP_CAP,
    buildSweepBudgets,
    computeBudgetCurve,
    marginalRoiPer1000,
    solveAtBudget,
  };
}));
