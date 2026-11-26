/**
 * Classroom indoor PM2.5 box model, air-cleaner sizing and budget.
 *
 * Model: one well-mixed room at steady state with a constant outdoor PM2.5 level.
 *   dC/dt = P * a * C_out - (a + k + e_hvac + e_cleaners) * C
 *   C_ss  = P * a * C_out / (a + k + e_hvac + e_cleaners)
 * where a is the outdoor air exchange rate (1/h), P the envelope penetration factor,
 * k the indoor deposition rate, e_hvac the clean air delivered by the building filter and
 * e_cleaners = N * CADR * 60 / V the equivalent air changes from portable cleaners.
 *
 * Every room parameter, cleaner rating and price below is a stated engineering assumption,
 * not a measurement from any real school, a quote, or a live sensor feed.
 */

import { pm25ToAqi, sanitizePm25 } from './epa-aqi.mjs';

export const PENETRATION_FACTOR = 0.8;
export const DEPOSITION_ACH = 0.2;
export const TARGET_CLEAN_ACH = 5;
export const TARGET_INDOOR_PM25 = 9.0;
export const MAX_CLEANERS_CONTROL = 6;
export const MAX_RECOMMENDED_UNITS = 40;
export const CHART_MINUTES = 120;
export const CHART_STEP_MINUTES = 5;

export const LIMITS = Object.freeze({
  areaSqFt: Object.freeze({ min: 100, max: 20000 }),
  ceilingFt: Object.freeze({ min: 7, max: 40 }),
  students: Object.freeze({ min: 1, max: 500 }),
  cleanerCount: Object.freeze({ min: 0, max: MAX_CLEANERS_CONTROL }),
});

/** Room presets. outdoorAch and hvacCleanAch are modeled assumptions for each building type. */
export const ROOM_TYPES = Object.freeze({
  portable: Object.freeze({ id: 'portable', areaSqFt: 768, ceilingFt: 8, students: 30, outdoorAch: 1.0, hvacCleanAch: 0.5 }),
  standard: Object.freeze({ id: 'standard', areaSqFt: 900, ceilingFt: 10, students: 26, outdoorAch: 0.6, hvacCleanAch: 1.0 }),
  gym: Object.freeze({ id: 'gym', areaSqFt: 6000, ceilingFt: 20, students: 120, outdoorAch: 0.5, hvacCleanAch: 0.5 }),
});

/** Portable cleaner types. CADR in cubic feet per minute; prices are planning ranges in USD. */
export const CLEANER_TYPES = Object.freeze({
  cr_box: Object.freeze({ id: 'cr_box', cadrCfm: 380, unitLow: 70, unitHigh: 130, filterLow: 50, filterHigh: 100 }),
  mid_hepa: Object.freeze({ id: 'mid_hepa', cadrCfm: 250, unitLow: 250, unitHigh: 450, filterLow: 60, filterHigh: 140 }),
  commercial_hepa: Object.freeze({ id: 'commercial_hepa', cadrCfm: 650, unitLow: 800, unitHigh: 1500, filterLow: 150, filterHigh: 300 }),
});

/** Clamp to [min, max]; non-finite or non-numeric input falls back. */
export function clampNumber(raw, min, max, fallback) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return fallback;
  if (typeof raw === 'string' && raw.trim() === '') return fallback;
  if (typeof raw !== 'number' && typeof raw !== 'string') return fallback;
  const n = Number(raw);
  if (Number.isNaN(n)) return fallback;
  if (n === Infinity) return max;
  if (n === -Infinity) return min;
  return Math.min(max, Math.max(min, n));
}

/** Normalize a full planner input. Unknown ids fall back to the first preset. Never returns NaN. */
export function sanitizeInputs(input) {
  const src = input && typeof input === 'object' ? input : {};
  const roomType = Object.prototype.hasOwnProperty.call(ROOM_TYPES, src.roomType) ? src.roomType : 'standard';
  const room = ROOM_TYPES[roomType];
  const cleanerType = Object.prototype.hasOwnProperty.call(CLEANER_TYPES, src.cleanerType) ? src.cleanerType : 'cr_box';
  const pm = sanitizePm25(src.outdoorPm25);
  return {
    outdoorPm25: pm.valid ? pm.value : pm.raw,
    roomType,
    areaSqFt: Math.round(clampNumber(src.areaSqFt, LIMITS.areaSqFt.min, LIMITS.areaSqFt.max, room.areaSqFt)),
    ceilingFt: Math.round(clampNumber(src.ceilingFt, LIMITS.ceilingFt.min, LIMITS.ceilingFt.max, room.ceilingFt) * 10) / 10,
    students: Math.round(clampNumber(src.students, LIMITS.students.min, LIMITS.students.max, room.students)),
    cleanerType,
    cleanerCount: Math.round(clampNumber(src.cleanerCount, LIMITS.cleanerCount.min, LIMITS.cleanerCount.max, 0)),
  };
}

/** Equivalent air changes per hour delivered by N cleaners in a room of volume V (ft3). */
export function cleanerAch(cadrCfm, count, volumeFt3) {
  if (!(volumeFt3 > 0) || !(cadrCfm > 0) || !(count > 0)) return 0;
  const v = (count * cadrCfm * 60) / volumeFt3;
  return Number.isFinite(v) ? v : 0;
}

/** Steady-state indoor PM2.5 for the box model. */
export function steadyStateIndoor(outdoorPm25, outdoorAch, extraCleanAch) {
  const removal = outdoorAch + DEPOSITION_ACH + Math.max(0, extraCleanAch);
  if (!(removal > 0)) return outdoorPm25;
  return (PENETRATION_FACTOR * outdoorAch * outdoorPm25) / removal;
}

/** Concentration curve after cleaners switch on at t = 0, starting from the no-cleaner level. */
export function decayCurve(startPm25, endPm25, totalRemovalAch, minutes = CHART_MINUTES, step = CHART_STEP_MINUTES) {
  const pts = [];
  for (let m = 0; m <= minutes; m += step) {
    const c = endPm25 + (startPm25 - endPm25) * Math.exp(-totalRemovalAch * (m / 60));
    pts.push({ minute: m, pm25: Number.isFinite(c) ? c : endPm25 });
  }
  return pts;
}

/** Minutes until the indoor level has closed 90 percent of the gap to the new steady state. */
export function minutesTo90(totalRemovalAch) {
  if (!(totalRemovalAch > 0)) return null;
  return (Math.log(10) / totalRemovalAch) * 60;
}

function roomState(s, count) {
  const room = ROOM_TYPES[s.roomType];
  const cleaner = CLEANER_TYPES[s.cleanerType];
  const volumeFt3 = s.areaSqFt * s.ceilingFt;
  const portableAch = cleanerAch(cleaner.cadrCfm, count, volumeFt3);
  const cleanAch = room.hvacCleanAch + portableAch;
  const indoorPm25 = steadyStateIndoor(s.outdoorPm25, room.outdoorAch, cleanAch);
  return {
    volumeFt3,
    portableAch,
    cleanAch,
    totalRemovalAch: room.outdoorAch + DEPOSITION_ACH + cleanAch,
    indoorPm25,
  };
}

/** Does this count meet both modeled planning targets: clean air changes and unrounded indoor PM2.5? */
export function meetsTargets(state) {
  return state.cleanAch >= TARGET_CLEAN_ACH && state.indoorPm25 <= TARGET_INDOOR_PM25;
}

/**
 * Smallest unit count of the chosen cleaner type that reaches TARGET_CLEAN_ACH and keeps
 * modeled indoor PM2.5 at or below TARGET_INDOOR_PM25. Returns { count, capped }; capped is
 * true when even MAX_RECOMMENDED_UNITS units would not reach both targets.
 */
export function recommendUnits(input) {
  const s = sanitizeInputs(input);
  if (!sanitizePm25(s.outdoorPm25).valid) return { count: null, capped: false, inputValid: false };
  for (let n = 0; n <= MAX_RECOMMENDED_UNITS; n += 1) {
    if (meetsTargets(roomState(s, n))) return { count: n, capped: false };
  }
  return { count: MAX_RECOMMENDED_UNITS, capped: true };
}

/** Cost range for N units of a cleaner type, with a per-student first-year figure. */
export function budgetFor(cleanerType, count, students) {
  const c = CLEANER_TYPES[cleanerType] || CLEANER_TYPES.cr_box;
  const n = Math.max(0, Math.round(clampNumber(count, 0, MAX_RECOMMENDED_UNITS, 0)));
  const kids = Math.max(1, Math.round(clampNumber(students, LIMITS.students.min, LIMITS.students.max, 1)));
  const upfrontLow = c.unitLow * n;
  const upfrontHigh = c.unitHigh * n;
  const annualLow = c.filterLow * n;
  const annualHigh = c.filterHigh * n;
  const firstYearLow = upfrontLow + annualLow;
  const firstYearHigh = upfrontHigh + annualHigh;
  return {
    count: n,
    upfrontLow,
    upfrontHigh,
    annualLow,
    annualHigh,
    firstYearLow,
    firstYearHigh,
    perStudentLow: firstYearLow / kids,
    perStudentHigh: firstYearHigh / kids,
  };
}

/** Full planner result for the three outputs. Invalid PM2.5 returns null metrics rather than a false plan. */
export function planClassroom(input) {
  const s = sanitizeInputs(input);
  const outdoor = pm25ToAqi(s.outdoorPm25);
  const volumeFt3 = s.areaSqFt * s.ceilingFt;
  if (!outdoor.inputValid) {
    return {
      inputs: s,
      inputValid: false,
      volumeFt3,
      outdoor,
      baseline: null,
      withCleaners: null,
      eachGain: null,
      reductionPct: null,
      minutesTo90: null,
      curve: [],
      endpointPm25: null,
      flatReason: null,
      hasDrop: false,
      meetsTargetsNow: false,
      recommended: { count: null, capped: false, inputValid: false, cleanAch: null, indoorPm25: null },
      budget: null,
      currentBudget: null,
    };
  }
  const baseline = roomState(s, 0);
  const withCleaners = roomState(s, s.cleanerCount);
  const rec = recommendUnits(s);
  const recState = roomState(s, rec.count);
  const reductionPct = baseline.indoorPm25 > 0
    ? ((baseline.indoorPm25 - withCleaners.indoorPm25) / baseline.indoorPm25) * 100 : 0;
  const curve = decayCurve(baseline.indoorPm25, withCleaners.indoorPm25, withCleaners.totalRemovalAch);
  const endpointPm25 = curve[curve.length - 1].pm25;
  const hasDrop = baseline.indoorPm25 > withCleaners.indoorPm25;
  const flatReason = s.outdoorPm25 === 0 ? 'zero_outdoor' : (s.cleanerCount === 0 ? 'no_cleaners' : null);
  return {
    inputs: s,
    inputValid: true,
    volumeFt3: baseline.volumeFt3,
    outdoor,
    baseline: { ...baseline, aqi: pm25ToAqi(baseline.indoorPm25) },
    withCleaners: { ...withCleaners, aqi: pm25ToAqi(withCleaners.indoorPm25) },
    eachGain: withCleaners.cleanAch - baseline.cleanAch,
    reductionPct,
    minutesTo90: hasDrop ? minutesTo90(withCleaners.totalRemovalAch) : null,
    curve,
    endpointPm25,
    flatReason: hasDrop ? null : flatReason,
    hasDrop,
    meetsTargetsNow: meetsTargets(withCleaners),
    recommended: { ...rec, cleanAch: recState.cleanAch, indoorPm25: recState.indoorPm25 },
    budget: budgetFor(s.cleanerType, rec.count, s.students),
    currentBudget: budgetFor(s.cleanerType, s.cleanerCount, s.students),
  };
}
