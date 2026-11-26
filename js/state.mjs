/**
 * Scenario presets and URL hash state. Pure functions so they can be unit tested.
 * The hash is the shareable source of truth; it wins over localStorage on load.
 */

import { sanitizeInputs } from './box-model.mjs';
import { formatPm25PlainDecimal } from './epa-aqi.mjs';
import { normalizeLang, LANGS } from './i18n.mjs';

/** Fixed demonstration scenarios. None of these is a measurement from a real school. */
export const PRESETS = Object.freeze({
  wildfire: Object.freeze({ outdoorPm25: 148.6, roomType: 'portable', areaSqFt: 768, ceilingFt: 8, students: 30, cleanerType: 'cr_box', cleanerCount: 2 }),
  haze: Object.freeze({ outdoorPm25: 38.2, roomType: 'standard', areaSqFt: 900, ceilingFt: 10, students: 26, cleanerType: 'mid_hepa', cleanerCount: 1 }),
  clear: Object.freeze({ outdoorPm25: 6.2, roomType: 'standard', areaSqFt: 900, ceilingFt: 10, students: 24, cleanerType: 'cr_box', cleanerCount: 0 }),
});

export const PRESET_IDS = Object.freeze(Object.keys(PRESETS));
export const DEMO_PRESET = 'wildfire';
export const START_PRESET = 'clear';

const FIELDS = Object.freeze(['outdoorPm25', 'roomType', 'areaSqFt', 'ceilingFt', 'students', 'cleanerType', 'cleanerCount']);
const SHORT = Object.freeze({ outdoorPm25: 'pm', roomType: 'room', areaSqFt: 'area', ceilingFt: 'ceil', students: 'kids', cleanerType: 'unit', cleanerCount: 'n' });
const SCENARIO_PARAM_KEYS = new Set([
  'pm', 'pm25', 'pm2.5', 'outdoorpm', 'outdoorpm25',
  'room', 'roomtype', 'area', 'sqft', 'areasqft', 'ceil', 'ceiling', 'ceilingft',
  'kids', 'students', 'studentcount', 'unit', 'units', 'cleaner', 'cleaners', 'cleanertype',
  'n', 'count', 'cleanercount', 'preset',
]);

/** Which preset (if any) exactly matches a state; otherwise 'custom'. */
export function presetFor(state) {
  const s = sanitizeInputs(state);
  for (const id of PRESET_IDS) {
    const p = PRESETS[id];
    if (FIELDS.every((f) => p[f] === s[f])) return id;
  }
  return 'custom';
}

function serializeField(field, value) {
  if (field === 'outdoorPm25') {
    const plain = formatPm25PlainDecimal(value);
    if (plain !== null) return plain;
  }
  return String(value);
}

/** Encode lang and inputs to a hash string without the leading '#'. */
export function encodeHash(state, lang) {
  const s = sanitizeInputs(state);
  const params = new URLSearchParams();
  params.set('lang', normalizeLang(lang));
  for (const f of FIELDS) params.set(SHORT[f], serializeField(f, s[f]));
  return params.toString();
}

/**
 * Decode a location hash. Returns { lang, state, hasState }. Garbage is ignored and
 * missing fields fall back to the starting preset, except that a scenario hash without
 * pm keeps PM2.5 missing instead of borrowing the clear-day sample.
 */
export function decodeHash(hash) {
  const raw = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
  let params;
  try {
    params = new URLSearchParams(raw.slice(0, 2000));
  } catch {
    params = new URLSearchParams();
  }
  const langRaw = params.get('lang');
  const lang = LANGS.includes(langRaw) ? langRaw : null;
  const base = { ...PRESETS[START_PRESET] };
  let hasState = false;
  let hasScenarioParam = false;
  for (const key of params.keys()) {
    if (SCENARIO_PARAM_KEYS.has(key.toLowerCase())) hasScenarioParam = true;
  }
  for (const f of FIELDS) {
    const v = params.get(SHORT[f]);
    if (v !== null) {
      hasState = true;
      base[f] = f === 'roomType' || f === 'cleanerType' || f === 'outdoorPm25' ? v : Number(v);
    }
  }
  if (hasScenarioParam && params.get(SHORT.outdoorPm25) === null) base.outdoorPm25 = '';
  return { lang, state: sanitizeInputs(base), hasState: hasState || hasScenarioParam };
}
