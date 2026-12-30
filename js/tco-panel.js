'use strict';

/* School Air Action Planner multi-year plan total cost of ownership (TCO) panel.
   Computes the five-year cost of the exact selected plan, broken down year by year:
   Year 1 carries the first-year purchase and installation costs, and Years 2 through 5
   carry the recurring annual filter and maintenance costs. Every number is read
   directly from the cost model in core.js (mervCosts, PORTABLE_TYPES annual costs,
   and the per-option costs already computed by the optimizer). UMD so the same code
   runs in a browser from file:// and in node --test without a build step. This module
   is purely additive: it never modifies the core physics, the optimizer, or any
   pre-existing module. */
(function attachTcoPanel(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.SchoolAirTcoPanel = factory(root.SchoolAirCore);
}(typeof globalThis !== 'undefined' ? globalThis : self, function buildTcoPanel(Core) {
  const TCO_YEARS = 5;

  function resolvePlan(rawPlan) {
    if (rawPlan === null || rawPlan === undefined || typeof rawPlan !== 'object') {
      return { inputValid: false, summary: null };
    }
    if ('inputValid' in rawPlan) return rawPlan;
    return Core.planCampus(rawPlan);
  }

  /* Fail-closed year count: always an integer from 1 to 10, defaulting to 5. */
  function sanitizeYears(raw) {
    if (raw === null || raw === undefined || typeof raw === 'boolean') return TCO_YEARS;
    const n = Number(raw);
    if (!Number.isFinite(n)) return TCO_YEARS;
    return Math.min(10, Math.max(1, Math.round(n)));
  }

  /* Compute the multi-year TCO for the current plan. For each funded room, Year 1
     is the first-year cost in the active cost case, and each subsequent year is the
     recurring annual cost in the same cost case. Unfunded rooms contribute zero.
     Returns null when the plan is invalid so the caller can hide the panel. */
  function computePlanTco(rawPlan, rawYears) {
    const plan = resolvePlan(rawPlan);
    if (!plan.inputValid || !plan.summary) return null;
    const years = sanitizeYears(rawYears);
    const costCase = plan.scenario.costCase;
    const s = plan.summary;

    const roomRows = [];
    for (let i = 0; i < s.rows.length; i += 1) {
      const row = s.rows[i];
      const firstYear = row.selected.costs.firstYear[costCase];
      const annual = row.selected.costs.annual[costCase];
      if (firstYear <= 0 && annual <= 0) continue;
      const yearCosts = [];
      for (let y = 0; y < years; y += 1) {
        yearCosts.push(y === 0 ? firstYear : annual);
      }
      const total = yearCosts.reduce((acc, v) => acc + v, 0);
      roomRows.push({
        room: row.room,
        action: { ...row.action },
        firstYear,
        annual,
        yearCosts,
        total,
        funded: firstYear > 0,
      });
    }

    /* Campus-wide year-by-year totals. */
    const campusYears = [];
    for (let y = 0; y < years; y += 1) {
      campusYears.push(roomRows.reduce((acc, r) => acc + r.yearCosts[y], 0));
    }
    const firstYearTotal = campusYears[0] || 0;
    const recurringAnnual = years > 1 ? (campusYears[1] || 0) : 0;
    const totalTco = campusYears.reduce((acc, v) => acc + v, 0);

    return {
      inputValid: true,
      years,
      costCase,
      rooms: roomRows,
      campusYears,
      firstYearTotal,
      recurringAnnual,
      totalTco,
      fundedRooms: roomRows.filter((r) => r.funded).length,
    };
  }

  return {
    TCO_YEARS,
    sanitizeYears,
    computePlanTco,
  };
}));
