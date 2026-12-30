'use strict';

/* School Air Action Planner equity-weighted sensitivity view. Re-runs the exact
   optimizer from core.js with vulnerability-weighted student-hours for high-sensitivity
   rooms (nurse offices and portable classrooms), so a school board can see how the
   allocation would change if those rooms were prioritized. The default unweighted
   plan is always computed alongside for side-by-side comparison. This is a read-only
   sensitivity view: it never modifies the user's scenario, the default plan, or any
   pre-existing module. UMD so the same code runs in a browser from file:// and in
   node --test without a build step. */
(function attachEquitySensitivity(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./core.js'), require('./stress-test.js'));
  } else {
    root.SchoolAirEquitySensitivity = factory(root.SchoolAirCore, root.SchoolAirStressTest);
  }
}(typeof globalThis !== 'undefined' ? globalThis : self, function buildEquitySensitivity(Core, StressTest) {
  const DEFAULT_WEIGHT = 2.0;
  const MIN_WEIGHT = 1.0;
  const MAX_WEIGHT = 5.0;

  /* Fail-closed weight: a finite number in [1.0, 5.0], defaulting to 2.0. */
  function sanitizeWeight(raw) {
    if (raw === null || raw === undefined || typeof raw === 'boolean') return DEFAULT_WEIGHT;
    const n = Number(raw);
    if (!Number.isFinite(n)) return DEFAULT_WEIGHT;
    return Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, n));
  }

  function isSensitiveRoom(room) {
    if (StressTest && typeof StressTest.isSensitiveRoom === 'function') {
      return StressTest.isSensitiveRoom(room);
    }
    return room && (room.type === 'nurse' || room.type === 'portable');
  }

  function resolveScenario(rawScenario) {
    if (rawScenario === null || rawScenario === undefined || typeof rawScenario !== 'object') return null;
    return Core.sanitizeScenario(rawScenario);
  }

  /* Build a copy of the scenario where sensitive rooms have their student counts
     multiplied by the weight. The optimizer uses students * occupiedHours as the
     student-hour weight, so scaling students scales the objective weight for those
     rooms. Non-sensitive rooms are copied unchanged. */
  function buildWeightedScenario(scenario, weight) {
    return {
      ...scenario,
      rooms: scenario.rooms.map((room) => {
        if (!isSensitiveRoom(room)) return { ...room };
        const scaled = Math.round(room.students * weight);
        return { ...room, students: Math.min(500, Math.max(0, scaled)) };
      }),
    };
  }

  /* Extract a compact per-room summary from a plan for comparison. */
  function summarizePlanRooms(plan) {
    if (!plan.inputValid || !plan.summary) return [];
    return plan.summary.rows.map((row) => ({
      roomName: row.room.name,
      roomType: row.room.type,
      sensitive: isSensitiveRoom(row.room),
      funded: row.cost > 0,
      cost: row.cost,
      action: { ...row.action },
      finalPm25: row.finalPm25,
      targetMet: row.targetMet,
    }));
  }

  /* Compute the equity-weighted sensitivity comparison. Returns the default
   * (unweighted) plan summary, the weighted plan summary, and a per-room diff.
   * Returns null when the scenario is invalid. */
  function computeEquitySensitivity(rawScenario, rawWeight) {
    const scenario = resolveScenario(rawScenario);
    if (!scenario) return null;
    const pm = Core.sanitizePm25(scenario.outdoorPm25);
    if (!pm.valid) return null;
    const weight = sanitizeWeight(rawWeight);

    const defaultPlan = Core.planCampus(scenario);
    if (!defaultPlan.inputValid || !defaultPlan.summary) return null;

    const weightedScenario = buildWeightedScenario(scenario, weight);
    const weightedPlan = Core.planCampus(weightedScenario);

    const defaultRooms = summarizePlanRooms(defaultPlan);
    const weightedRooms = weightedPlan.inputValid && weightedPlan.summary
      ? summarizePlanRooms(weightedPlan)
      : [];

    /* Per-room diff: only include rooms where funding status or action changed. */
    const changes = [];
    for (let i = 0; i < defaultRooms.length; i += 1) {
      const d = defaultRooms[i];
      const w = weightedRooms[i];
      if (!w) continue;
      const actionChanged = d.action.merv13 !== w.action.merv13
        || (d.action.hepaUnits || 0) !== (w.action.hepaUnits || 0)
        || (d.action.boxUnits || 0) !== (w.action.boxUnits || 0);
      const fundingChanged = d.funded !== w.funded;
      if (actionChanged || fundingChanged) {
        changes.push({
          roomName: d.roomName,
          roomType: d.roomType,
          sensitive: d.sensitive,
          defaultFunded: d.funded,
          weightedFunded: w.funded,
          defaultCost: d.cost,
          weightedCost: w.cost,
          defaultAction: d.action,
          weightedAction: w.action,
        });
      }
    }

    return {
      inputValid: true,
      weight,
      defaultPlan: {
        spent: defaultPlan.summary.spent,
        fundedRooms: defaultPlan.summary.fundedRooms,
        remaining: defaultPlan.summary.remaining,
        rooms: defaultRooms,
      },
      weightedPlan: weightedPlan.inputValid && weightedPlan.summary ? {
        spent: weightedPlan.summary.spent,
        fundedRooms: weightedPlan.summary.fundedRooms,
        remaining: weightedPlan.summary.remaining,
        rooms: weightedRooms,
      } : null,
      changes,
      changedCount: changes.length,
    };
  }

  return {
    DEFAULT_WEIGHT,
    MIN_WEIGHT,
    MAX_WEIGHT,
    sanitizeWeight,
    isSensitiveRoom,
    buildWeightedScenario,
    computeEquitySensitivity,
  };
}));
