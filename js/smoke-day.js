'use strict';

/* School Air Action Planner smoke day simulator. Runs the core.js room mass balance
   through one school day, 8:00 AM to 4:00 PM, for every room with and without the
   funded equipment package. The core model is the steady state of

     dC/dt = P x outdoorAch x outdoorPm25 - totalRemovalAch x C

   so the same equation has the exact time solution used here:

     C(t) = Css + (C0 - Css) x exp(-totalRemovalAch x t)

   Css and totalRemovalAch are read from Core.evaluateRoom and never recomputed.
   Outdoor smoke holds at the scenario value all day. Each room starts the day at its
   own steady state for outdoor air at 9.0 µg/m³, the top of the EPA Good range. UMD so
   the same code runs from file:// and in node --test without a build step. This module
   is purely additive: it never changes the plan, the core physics or the optimizer. */
(function attachSmokeDay(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.SchoolAirSmokeDay = factory(root.SchoolAirCore);
}(typeof globalThis !== 'undefined' ? globalThis : self, function buildSmokeDay(Core) {
  /* One outdoor PM2.5 value per scenario. Core.pm25ToAqi returns exactly the AQI named
     in the interface label for each one; tests/smoke-day.test.js enforces that. */
  const SCENARIOS = Object.freeze([
    Object.freeze({ key: 'moderate', aqi: 150, outdoorPm25: 55.4 }),
    Object.freeze({ key: 'heavy', aqi: 224, outdoorPm25: 148.6 }),
    Object.freeze({ key: 'severe', aqi: 300, outdoorPm25: 225.4 }),
  ]);
  const DEFAULT_SCENARIO = 'heavy';
  const START_HOUR = 8;
  const DAY_HOURS = 8;
  const PRE_SMOKE_OUTDOOR = 9.0;
  const THRESHOLD_GOOD = 9.0;
  /* Top of the EPA Moderate range. Unhealthy for Sensitive Groups starts at 35.5. */
  const THRESHOLD_MODERATE = 35.4;
  const NO_ACTION = Object.freeze({ merv13: false, hepaUnits: 0, boxUnits: 0 });

  function scenarioByKey(key) {
    return SCENARIOS.find((s) => s.key === key) || SCENARIOS.find((s) => s.key === DEFAULT_SCENARIO);
  }

  function resolvePlan(rawPlan) {
    if (rawPlan && typeof rawPlan === 'object' && 'inputValid' in rawPlan) return rawPlan;
    return Core.planCampus(rawPlan);
  }

  /* Time course for one room and one equipment package. */
  function roomCourse(room, outdoorPm25, action) {
    const smoke = Core.evaluateRoom(room, outdoorPm25, action);
    const before = Core.evaluateRoom(room, PRE_SMOKE_OUTDOOR, action);
    return {
      startPm25: before.indoorPm25,
      steadyPm25: smoke.indoorPm25,
      removalAch: smoke.totalRemovalAch,
    };
  }

  function pm25At(course, hours) {
    return course.steadyPm25 + (course.startPm25 - course.steadyPm25) * Math.exp(-course.removalAch * hours);
  }

  /* Nine readings on the hour, 8:00 AM through 4:00 PM. */
  function hourlyReadings(course) {
    return Array.from({ length: DAY_HOURS + 1 }, (_, h) => pm25At(course, h));
  }

  /* A clock hour counts only when the room stays at or below the threshold for the whole
     hour. The course moves in one direction, so checking both ends is exact. */
  function hoursAtOrBelow(readings, threshold) {
    let count = 0;
    for (let h = 0; h < DAY_HOURS; h += 1) {
      if (Math.max(readings[h], readings[h + 1]) <= threshold + 1e-9) count += 1;
    }
    return count;
  }

  function summarizeCourse(course) {
    const readings = hourlyReadings(course);
    return {
      course,
      readings,
      peakPm25: Math.max(...readings),
      hoursAtModerate: hoursAtOrBelow(readings, THRESHOLD_MODERATE),
      hoursAtGood: hoursAtOrBelow(readings, THRESHOLD_GOOD),
    };
  }

  /* Student-hour-weighted mean PM2.5 across a set of rooms at one moment. */
  function groupPm25At(rows, side, hours) {
    const weight = rows.reduce((acc, r) => acc + r.studentHours, 0);
    if (!(weight > 0)) return 0;
    return rows.reduce((acc, r) => acc + r.studentHours * pm25At(r[side].course, hours), 0) / weight;
  }

  function summarizeGroup(rows) {
    const readings = (side) => Array.from({ length: DAY_HOURS + 1 }, (_, h) => groupPm25At(rows, side, h));
    const before = readings('before');
    const after = readings('after');
    const peakBefore = Math.max(...before);
    const peakAfter = Math.max(...after);
    return {
      rows,
      before,
      after,
      peakBefore,
      peakAfter,
      peakReduction: peakBefore - peakAfter,
      peakReductionPct: peakBefore > 0 ? ((peakBefore - peakAfter) / peakBefore) * 100 : 0,
    };
  }

  /* Full school-day result for the current plan. The funded package stays fixed at the
     exact optimizer selections, so choosing a smoke scenario never re-plans the budget. */
  function computeSmokeDay(rawPlan, scenarioKey) {
    const plan = resolvePlan(rawPlan);
    if (!plan.inputValid || !plan.summary) return { inputValid: false, rooms: [], group: null };
    const smoke = scenarioByKey(scenarioKey);
    const rooms = plan.roomEvals.map((roomEval, i) => {
      const room = roomEval.room;
      const selected = plan.optimized.selections[i];
      const cost = selected.costs.firstYear[plan.scenario.costCase];
      return {
        room,
        action: selected.action,
        cost,
        funded: cost > 0,
        studentHours: room.students * Math.min(room.occupiedHours, DAY_HOURS),
        before: summarizeCourse(roomCourse(room, smoke.outdoorPm25, NO_ACTION)),
        after: summarizeCourse(roomCourse(room, smoke.outdoorPm25, selected.action)),
      };
    });
    /* Student-hours are spread evenly over the eight clock hours. */
    const studentHours = (side, field) => rooms.reduce((acc, r) => acc + (r.studentHours * r[side][field]) / DAY_HOURS, 0);
    const roomHours = (side) => rooms.reduce((acc, r) => acc + r[side].hoursAtModerate, 0);
    const occupied = rooms.filter((r) => r.studentHours > 0);
    const fundedOccupied = occupied.filter((r) => r.funded);
    const groupFunded = fundedOccupied.length > 0;
    return {
      inputValid: true,
      scenario: smoke,
      outdoor: Core.pm25ToAqi(smoke.outdoorPm25),
      rooms,
      fundedCount: rooms.filter((r) => r.funded).length,
      groupFunded,
      group: occupied.length ? summarizeGroup(groupFunded ? fundedOccupied : occupied) : null,
      totalStudentHours: rooms.reduce((acc, r) => acc + r.studentHours, 0),
      hoursBefore: studentHours('before', 'hoursAtModerate'),
      hoursAfter: studentHours('after', 'hoursAtModerate'),
      goodHoursBefore: studentHours('before', 'hoursAtGood'),
      goodHoursAfter: studentHours('after', 'hoursAtGood'),
      roomHoursBefore: roomHours('before'),
      roomHoursAfter: roomHours('after'),
      totalRoomHours: rooms.length * DAY_HOURS,
    };
  }

  return {
    SCENARIOS,
    DEFAULT_SCENARIO,
    START_HOUR,
    DAY_HOURS,
    PRE_SMOKE_OUTDOOR,
    THRESHOLD_GOOD,
    THRESHOLD_MODERATE,
    scenarioByKey,
    roomCourse,
    pm25At,
    hourlyReadings,
    hoursAtOrBelow,
    groupPm25At,
    summarizeGroup,
    computeSmokeDay,
  };
}));
