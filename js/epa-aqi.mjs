/**
 * EPA PM2.5 AQI (2024 revision) and school outdoor-activity decision.
 *
 * Breakpoints: US EPA revised PM2.5 AQI table, effective May 6, 2024.
 * Concentrations are truncated to 0.1 ug/m3 before lookup, as the AQI method requires.
 * This module takes one PM2.5 value. It does not compute NowCast and reads no live feed.
 *
 * The activity wording below is a planning summary keyed to the AQI category. It is a
 * screening aid, not medical advice, and must be checked against district policy.
 */

/** Concentrations are stored in integer tenths so boundary tests never depend on float error. */
export const PM25_BREAKPOINTS_2024 = Object.freeze([
  Object.freeze({ key: 'good', lo10: 0, hi10: 90, iLo: 0, iHi: 50, level: 0 }),
  Object.freeze({ key: 'moderate', lo10: 91, hi10: 354, iLo: 51, iHi: 100, level: 1 }),
  Object.freeze({ key: 'usg', lo10: 355, hi10: 554, iLo: 101, iHi: 150, level: 2 }),
  Object.freeze({ key: 'unhealthy', lo10: 555, hi10: 1254, iLo: 151, iHi: 200, level: 3 }),
  Object.freeze({ key: 'very_unhealthy', lo10: 1255, hi10: 2254, iLo: 201, iHi: 300, level: 4 }),
  Object.freeze({ key: 'hazardous', lo10: 2255, hi10: 3254, iLo: 301, iHi: 500, level: 5 }),
]);

export const CATEGORY_KEYS = Object.freeze(PM25_BREAKPOINTS_2024.map((b) => b.key));

/** Highest PM2.5 the planner accepts (the slider ceiling). */
export const PM25_INPUT_MAX = 500;

const STRICT_DECIMAL_PM25 = /^\s*(?:\d+(?:\.\d*)?|\.\d+)\s*$/;

/** Lower edge of each category in ug/m3, for slider markers. */
export const CATEGORY_MARKERS = Object.freeze(
  PM25_BREAKPOINTS_2024.map((b) => Object.freeze({ key: b.key, pm25: b.lo10 / 10 })),
);

function preservedInvalidInput(raw) {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  return '';
}

function invalidPm25(raw, reason) {
  return { value: null, valid: false, reason, raw: preservedInvalidInput(raw) };
}

/**
 * Validate an input as a finite PM2.5 value inside 0..PM25_INPUT_MAX.
 * Returns { value, valid, reason, raw }. Invalid input keeps its raw display value and
 * value stays null so a bad reading can never masquerade as 0 or 500 downstream.
 */
export function sanitizePm25(raw) {
  if (raw === null || raw === undefined) return invalidPm25(raw, 'missing');
  if (typeof raw === 'boolean') return invalidPm25(raw, 'invalid');
  if (typeof raw === 'string' && raw.trim() === '') return invalidPm25(raw, 'missing');
  if (typeof raw !== 'number' && typeof raw !== 'string') return invalidPm25(raw, 'invalid');
  if (typeof raw === 'string' && !STRICT_DECIMAL_PM25.test(raw)) return invalidPm25(raw, 'invalid');
  const n = Number(raw);
  if (!Number.isFinite(n) || Object.is(n, -0)) return invalidPm25(raw, 'invalid');
  if (n < 0 || n > PM25_INPUT_MAX) return invalidPm25(raw, 'range');
  return { value: n, valid: true, reason: null, raw: n };
}

function trimFractionalZeros(text) {
  if (!text.includes('.')) return text;
  return text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

function expandExponentialDecimal(text) {
  const [coefficient, exponentText] = text.toLowerCase().split('e');
  const exponent = Number(exponentText);
  const sign = coefficient.startsWith('-') ? '-' : '';
  const unsigned = sign ? coefficient.slice(1) : coefficient;
  const [integerPart, fractionPart = ''] = unsigned.split('.');
  const digits = `${integerPart}${fractionPart}`;
  const point = integerPart.length + exponent;
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/**
 * Format a valid PM2.5 value as a plain decimal string, never in scientific notation.
 * Fractional trailing zeros are removed. Returns null for invalid input so callers can
 * preserve the invalid raw text instead of making it look accepted.
 */
export function formatPm25PlainDecimal(raw) {
  const parsed = sanitizePm25(raw);
  if (!parsed.valid) return null;
  let text = String(parsed.value);
  if (/[eE]/.test(text)) text = expandExponentialDecimal(text);
  return trimFractionalZeros(text);
}

/**
 * Truncate to 0.1 ug/m3 as integer tenths. The shortest decimal string is used instead of a
 * large epsilon on value * 10, because a large epsilon also rounds a value such as 35.499999999
 * up to 355 and would put it in the next AQI category. Negative values (never valid as PM2.5)
 * keep the historical floor behavior.
 */
export function truncateToTenths(value) {
  if (!Number.isFinite(value)) return NaN;
  if (value < 0) return Math.floor(value * 10 + 1e-7);
  const text = String(value);
  if (/[eE]/.test(text)) return Math.floor(value * 10 + 1e-7);
  const [whole, frac = ''] = text.split('.');
  return Number(whole) * 10 + Number(frac[0] || '0');
}

/**
 * PM2.5 (ug/m3) to EPA 2024 AQI.
 * Above 325.4 the AQI is "beyond index": aqi is reported as 500 with beyondIndex true.
 */
export function pm25ToAqi(raw) {
  const { value, valid, reason } = sanitizePm25(raw);
  if (!valid) {
    return { pm25: null, aqi: null, key: null, level: -1, beyondIndex: false, inputValid: false, invalidReason: reason };
  }
  const c10 = truncateToTenths(value);
  const pm25 = c10 / 10;
  for (const bp of PM25_BREAKPOINTS_2024) {
    if (c10 >= bp.lo10 && c10 <= bp.hi10) {
      const aqi = Math.round(((bp.iHi - bp.iLo) / (bp.hi10 - bp.lo10)) * (c10 - bp.lo10) + bp.iLo);
      return { pm25, aqi, key: bp.key, level: bp.level, beyondIndex: false, inputValid: true, invalidReason: null };
    }
  }
  const top = PM25_BREAKPOINTS_2024[PM25_BREAKPOINTS_2024.length - 1];
  return { pm25, aqi: 500, key: top.key, level: top.level, beyondIndex: true, inputValid: true, invalidReason: null };
}

/** Category key for a PM2.5 value. */
export function categoryFor(raw) {
  return pm25ToAqi(raw).key;
}

/**
 * Outdoor activity decision for a school day. Returns i18n keys, never prose, so the
 * UI and print sheet stay in the chosen language.
 */
export function outdoorDecision(raw) {
  const aqi = pm25ToAqi(raw);
  const k = aqi.key;
  const valid = aqi.inputValid;
  return {
    ...aqi,
    headlineKey: valid ? `decision.${k}.headline` : null,
    generalKey: valid ? `decision.${k}.general` : null,
    sensitiveKey: valid ? `decision.${k}.sensitive` : null,
    athleticsKey: valid ? `decision.${k}.athletics` : null,
    categoryKey: valid ? `category.${k}` : null,
    /** true when the guidance is to move activities indoors or reschedule them */
    recessIndoors: valid && aqi.level >= 4,
    /** true when the guidance is for all children, including sensitive students, to stay indoors */
    sensitiveIndoors: valid && aqi.level >= 4,
    /** true when the district emergency plan should be checked */
    emergencyCheck: valid && aqi.level >= 5,
  };
}

/**
 * Category-weighted slider scale. Each AQI category gets an equal share of the track so
 * Good and Moderate are not squeezed into the first few pixels of a 0 to 500 range.
 * Position runs 0..SLIDER_MAX; edges are the top of each category plus the input max.
 */
export const SLIDER_EDGES_PM = Object.freeze([0, 9.0, 35.4, 55.4, 125.4, 225.4, 325.4, PM25_INPUT_MAX]);
export const SLIDER_SEGMENT = 100;
export const SLIDER_MAX = SLIDER_SEGMENT * (SLIDER_EDGES_PM.length - 1);

/** Slider position to PM2.5, rounded to 0.1. */
export function sliderToPm25(pos) {
  const p = Number(pos);
  if (!Number.isFinite(p) || p <= 0) return 0;
  if (p >= SLIDER_MAX) return PM25_INPUT_MAX;
  const seg = Math.floor(p / SLIDER_SEGMENT);
  const frac = (p - seg * SLIDER_SEGMENT) / SLIDER_SEGMENT;
  const lo = SLIDER_EDGES_PM[seg];
  const hi = SLIDER_EDGES_PM[seg + 1];
  return Math.round((lo + frac * (hi - lo)) * 10) / 10;
}

/** PM2.5 to slider position (inverse of sliderToPm25, before rounding). */
export function pm25ToSlider(pm) {
  const parsed = sanitizePm25(pm);
  if (!parsed.valid) return 0;
  const v = parsed.value;
  for (let i = 0; i < SLIDER_EDGES_PM.length - 1; i += 1) {
    const lo = SLIDER_EDGES_PM[i];
    const hi = SLIDER_EDGES_PM[i + 1];
    if (v <= hi) return i * SLIDER_SEGMENT + ((v - lo) / (hi - lo)) * SLIDER_SEGMENT;
  }
  return SLIDER_MAX;
}
