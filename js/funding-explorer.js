'use strict';

/* School Air Action Planner interactive marginal funding explorer. Given the current
   plan and an extra dollar amount, runs the exact optimizer at (current budget + extra)
   and diffs the result against the current plan to show exactly what the additional
   funding would buy. Read-only analysis: it never modifies the user's scenario or the
   current plan. UMD so the same code runs in a browser from file:// and in node --test
   without a build step. This module is purely additive. */
(function attachFundingExplorer(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.SchoolAirFundingExplorer = factory(root.SchoolAirCore);
}(typeof globalThis !== 'undefined' ? globalThis : self, function buildFundingExplorer(Core) {
  const MAX_EXTRA = 100000;

  function resolvePlan(rawPlan) {
    if (rawPlan === null || rawPlan === undefined || typeof rawPlan !== 'object') {
      return { inputValid: false, summary: null };
    }
    if ('inputValid' in rawPlan) return rawPlan;
    return Core.planCampus(rawPlan);
  }

  /* Fail-closed extra budget: a whole-dollar integer from 0 to MAX_EXTRA. */
  function sanitizeExtraBudget(raw) {
    if (raw === null || raw === undefined || typeof raw === 'boolean') return 0;
    if (typeof raw === 'string' && raw.trim() === '') return 0;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    const rounded = Math.round(n);
    return Math.min(MAX_EXTRA, Math.max(0, rounded));
  }

  /* Compare two plans room by room and return the list of changes: rooms that gained
     funding, lost funding, or changed action between the current plan and the plan at
     the higher budget. */
  function diffPlans(currentPlan, expandedPlan) {
    const changes = [];
    if (!currentPlan.summary || !expandedPlan.summary) return changes;
    const currentRows = currentPlan.summary.rows;
    const expandedRows = expandedPlan.summary.rows;
    for (let i = 0; i < currentRows.length; i += 1) {
      const cur = currentRows[i];
      const exp = expandedRows[i];
      if (!exp) continue;
      const curAction = cur.action;
      const expAction = exp.action;
      const actionChanged = curAction.merv13 !== expAction.merv13
        || (curAction.hepaUnits || 0) !== (expAction.hepaUnits || 0)
        || (curAction.boxUnits || 0) !== (expAction.boxUnits || 0);
      const fundingChanged = (cur.cost > 0) !== (exp.cost > 0);
      if (!actionChanged && !fundingChanged) continue;
      /* Only report gains: rooms that got more funding or a richer action. */
      const isGain = exp.cost > cur.cost
        || (!curAction.merv13 && expAction.merv13)
        || (expAction.hepaUnits || 0) > (curAction.hepaUnits || 0)
        || (expAction.boxUnits || 0) > (curAction.boxUnits || 0);
      if (!isGain) continue;
      changes.push({
        roomName: cur.room.name,
        roomType: cur.room.type,
        previousCost: cur.cost,
        newCost: exp.cost,
        additionalCost: exp.cost - cur.cost,
        previousAction: { ...curAction },
        newAction: { ...expAction },
        previousFinalPm25: cur.finalPm25,
        newFinalPm25: exp.finalPm25,
        pm25Reduction: cur.finalPm25 - exp.finalPm25,
        previousTargetMet: cur.targetMet,
        newTargetMet: exp.targetMet,
      });
    }
    /* Sort by additional cost ascending so the cheapest wins appear first. */
    return changes.sort((a, b) => (a.additionalCost - b.additionalCost) || a.roomName.localeCompare(b.roomName));
  }

  /* Compute what an extra budget amount would buy on top of the current plan.
   * Returns null when the plan is invalid. */
  function computeMarginalFunding(rawPlan, rawExtra) {
    const plan = resolvePlan(rawPlan);
    if (!plan.inputValid || !plan.summary) return null;
    const extra = sanitizeExtraBudget(rawExtra);
    const currentBudget = plan.scenario.budget;
    const currentSpent = plan.summary.spent;

    if (extra <= 0) {
      return {
        inputValid: true,
        extraBudget: 0,
        currentBudget,
        expandedBudget: currentBudget,
        currentSpent,
        expandedSpent: currentSpent,
        additionalSpent: 0,
        changes: [],
        changedCount: 0,
      };
    }

    const expandedBudget = Math.min(Core.MAX_BUDGET, currentBudget + extra);
    const expandedScenario = { ...plan.scenario, budget: expandedBudget };
    const expandedPlan = Core.planCampus(expandedScenario);
    if (!expandedPlan.inputValid || !expandedPlan.summary) return null;

    const changes = diffPlans(plan, expandedPlan);
    const additionalSpent = expandedPlan.summary.spent - currentSpent;

    return {
      inputValid: true,
      extraBudget: extra,
      currentBudget,
      expandedBudget,
      currentSpent,
      expandedSpent: expandedPlan.summary.spent,
      additionalSpent,
      changes,
      changedCount: changes.length,
    };
  }

  return {
    MAX_EXTRA,
    sanitizeExtraBudget,
    diffPlans,
    computeMarginalFunding,
  };
}));
