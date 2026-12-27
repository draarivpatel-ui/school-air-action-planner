'use strict';

/* School Air Action Planner smoke escalation stress-test and high-sensitivity room
   equity check. Holds the exact equipment package from the current optimal plan fixed
   while evaluating indoor PM2.5 across EPA 2024 outdoor escalation tiers, calling the
   real steady-state room physics in core.js directly. Also inspects the plan for
   unfunded nurse office and portable classrooms and computes the exact marginal
   first-year cost to fund the cheapest effective intervention for each. UMD so the
   same code runs in a browser from file:// and in node --test without a build step.
   This module is purely additive: it never modifies the core physics or optimizer. */
(function attachStressTest(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.SchoolAirStressTest = factory(root.SchoolAirCore);
}(typeof globalThis !== 'undefined' ? globalThis : self, function buildStressTest(Core) {
  /* EPA 2024 PM2.5 breakpoints: one representative outdoor value inside each
     escalation tier above Good, chosen so the tier key agrees exactly with
     Core.pm25ToAqi(outdoorPm25).key: 35.4 is the top of Moderate, 55.4 the top of
     USG, 125.4 the top of Unhealthy, and 148.6 (the app default wildfire
     demonstration value) sits inside Very Unhealthy. The aqiKey field is enforced
     against core.js by the regression test in tests/stress-test.test.js. */
  const SMOKE_TIERS = Object.freeze([
    Object.freeze({ key: 'moderate', aqiKey: 'moderate', outdoorPm25: 35.4 }),
    Object.freeze({ key: 'usg', aqiKey: 'usg', outdoorPm25: 55.4 }),
    Object.freeze({ key: 'unhealthy', aqiKey: 'unhealthy', outdoorPm25: 125.4 }),
    Object.freeze({ key: 'very_unhealthy', aqiKey: 'very_unhealthy', outdoorPm25: 148.6 }),
  ]);

  /* Student-hour thresholds reported in the stress-test table. */
  const THRESHOLD_GOOD = 9.0;
  const THRESHOLD_MODERATE = 35.4;

  /* Room types flagged as high-sensitivity for the equity check. */
  const SENSITIVE_TYPES = Object.freeze(['nurse', 'portable']);

  function isSensitiveRoom(room) {
    return SENSITIVE_TYPES.includes(room.type);
  }

  /* Hold the funded action for each room fixed and re-evaluate indoor PM2.5 at one
     outdoor tier using the exact core.js steady-state physics. Returns per-room
     baseline (no intervention) and funded (plan action) indoor PM2.5 plus student-hour
     counts at or below each threshold. */
  function evaluateTierAtOutdoor(plan, outdoorPm25) {
    const rows = [];
    for (let i = 0; i < plan.roomEvals.length; i += 1) {
      const roomEval = plan.roomEvals[i];
      const room = roomEval.room;
      const selected = plan.optimized.selections[i];
      const action = selected.action;
      const baseline = Core.evaluateRoom(room, outdoorPm25, { merv13: false, hepaUnits: 0, boxUnits: 0 });
      const funded = Core.evaluateRoom(room, outdoorPm25, action);
      const studentHours = room.students * room.occupiedHours;
      rows.push({
        room,
        action,
        cost: selected.costs.firstYear[plan.scenario.costCase],
        baselinePm25: baseline.indoorPm25,
        fundedPm25: funded.indoorPm25,
        studentHours,
        baselineAtGood: baseline.indoorPm25 <= THRESHOLD_GOOD + 1e-9 ? studentHours : 0,
        fundedAtGood: funded.indoorPm25 <= THRESHOLD_GOOD + 1e-9 ? studentHours : 0,
        baselineAtModerate: baseline.indoorPm25 <= THRESHOLD_MODERATE + 1e-9 ? studentHours : 0,
        fundedAtModerate: funded.indoorPm25 <= THRESHOLD_MODERATE + 1e-9 ? studentHours : 0,
      });
    }
    return rows;
  }

  /* Compute the full smoke escalation stress-test: for each EPA tier, the mean
     classroom PM2.5 across all rooms (baseline vs funded) and the student-hours kept
     at or below 9.0 and 35.4 µg/m³. The funded column holds the exact equipment
     package from the current optimal plan fixed. */
  function resolvePlan(rawPlan) {
    /* Accept either a ready plan (has inputValid + summary) or a raw scenario.
       An explicit inputValid: false plan is returned as-is so callers see the
       invalid state rather than a re-sanitized replan. */
    if (rawPlan && typeof rawPlan === 'object' && 'inputValid' in rawPlan) return rawPlan;
    return Core.planCampus(rawPlan);
  }

  function computeSmokeEscalation(rawPlan) {
    const plan = resolvePlan(rawPlan);
    if (!plan.inputValid || !plan.summary) {
      return { tiers: [], inputValid: false };
    }
    const tiers = SMOKE_TIERS.map((tier) => {
      const rows = evaluateTierAtOutdoor(plan, tier.outdoorPm25);
      const totalStudentHours = rows.reduce((acc, r) => acc + r.studentHours, 0);
      const weighted = (fn) => (totalStudentHours > 0
        ? rows.reduce((acc, r) => acc + fn(r) * r.studentHours, 0) / totalStudentHours
        : 0);
      return {
        key: tier.key,
        aqiKey: tier.aqiKey,
        outdoorPm25: tier.outdoorPm25,
        baselineMeanPm25: weighted((r) => r.baselinePm25),
        fundedMeanPm25: weighted((r) => r.fundedPm25),
        baselineHoursAtGood: rows.reduce((acc, r) => acc + r.baselineAtGood, 0),
        fundedHoursAtGood: rows.reduce((acc, r) => acc + r.fundedAtGood, 0),
        baselineHoursAtModerate: rows.reduce((acc, r) => acc + r.baselineAtModerate, 0),
        fundedHoursAtModerate: rows.reduce((acc, r) => acc + r.fundedAtModerate, 0),
        totalStudentHours,
        rooms: rows,
      };
    });
    return { tiers, inputValid: true, plan };
  }

  /* Find the cheapest effective intervention for one room that reduces indoor PM2.5
     below the current funded level at the scenario outdoor value. Returns the action,
     exact first-year cost in the active cost case, and modeled PM2.5 reduction, all
     computed directly from core.js. Returns null when no effective option exists. */
  function cheapestEffectiveIntervention(roomEval, currentAction, scenario) {
    const outdoor = scenario.outdoorPm25;
    const currentFinal = Core.evaluateRoom(roomEval.room, outdoor, currentAction);
    let best = null;
    for (const opt of roomEval.options) {
      if (opt.valueScaled <= 0) continue;
      const cost = opt.costs.firstYear[scenario.costCase];
      if (cost <= 0) continue;
      const action = opt.action;
      const sameAsCurrent = action.merv13 === currentAction.merv13
        && (action.hepaUnits || 0) === (currentAction.hepaUnits || 0)
        && (action.boxUnits || 0) === (currentAction.boxUnits || 0);
      if (sameAsCurrent) continue;
      const finalPm25 = opt.final.indoorPm25;
      if (!(finalPm25 < currentFinal.indoorPm25 - 1e-9)) continue;
      const reduction = currentFinal.indoorPm25 - finalPm25;
      if (!best || cost < best.cost || (cost === best.cost && opt.key < best.key)) {
        best = {
          key: opt.key,
          action: { ...action },
          cost,
          finalPm25,
          currentPm25: currentFinal.indoorPm25,
          reductionPm25: reduction,
        };
      }
    }
    return best;
  }

  /* High-sensitivity room equity check. Lists every nurse office and portable
     classroom, marks whether the current plan funds it, and for unfunded rooms
     computes the exact marginal first-year cost and modeled PM2.5 reduction to fund
     the cheapest effective intervention. An unfunded room whose no-intervention
     baseline is already at or below the 9.0 Good threshold gets reason
     'already_clean' with no marginal cost; one with no effective option gets
     'no_effective_option'. Read-only guidance: it never changes the exact DP
     optimizer result. */
  function computeEquityCheck(rawPlan) {
    const plan = resolvePlan(rawPlan);
    if (!plan.inputValid || !plan.summary) {
      return { rooms: [], inputValid: false, unweightedNote: true };
    }
    const rooms = [];
    for (let i = 0; i < plan.roomEvals.length; i += 1) {
      const roomEval = plan.roomEvals[i];
      const room = roomEval.room;
      if (!isSensitiveRoom(room)) continue;
      const selected = plan.optimized.selections[i];
      const funded = selected.costs.firstYear[plan.scenario.costCase] > 0;
      const entry = {
        room,
        type: room.type,
        funded,
        currentAction: { ...selected.action },
        currentCost: selected.costs.firstYear[plan.scenario.costCase],
        currentPm25: selected.final.indoorPm25,
        baselinePm25: null,
        marginal: null,
        reason: null,
      };
      if (!funded) {
        /* Honest edge case: when the room's no-intervention baseline is already at
           or below the 9.0 Good threshold, report already_clean instead of claiming
           no effective addition exists. A HEPA unit could still lower PM2.5 further,
           so the copy must state threshold compliance, not equipment limits. */
        const baseline = Core.evaluateRoom(room, plan.scenario.outdoorPm25, { merv13: false, hepaUnits: 0, boxUnits: 0 });
        entry.baselinePm25 = baseline.indoorPm25;
        if (baseline.indoorPm25 <= THRESHOLD_GOOD + 1e-9) {
          entry.reason = 'already_clean';
        } else {
          entry.marginal = cheapestEffectiveIntervention(roomEval, selected.action, plan.scenario);
          if (!entry.marginal) entry.reason = 'no_effective_option';
        }
      }
      rooms.push(entry);
    }
    return {
      rooms,
      inputValid: true,
      unweightedNote: true,
      unfundedCount: rooms.filter((r) => !r.funded).length,
      fundedCount: rooms.filter((r) => r.funded).length,
    };
  }

  return {
    SMOKE_TIERS,
    THRESHOLD_GOOD,
    THRESHOLD_MODERATE,
    SENSITIVE_TYPES,
    isSensitiveRoom,
    computeSmokeEscalation,
    computeEquityCheck,
    cheapestEffectiveIntervention,
    evaluateTierAtOutdoor,
  };
}));
