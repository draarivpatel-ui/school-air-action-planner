/**
 * Scenario presets and URL hash state. Pure functions so they can be unit tested.
 * The hash is the shareable source of truth; it wins over localStorage on load.
 */

import { sanitizeInputs } from './box-model.mjs';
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

/** Which preset (if any) exactly matches a state; otherwise 'custom'. */
export function presetFor(state) {
  const s = sanitizeInputs(state);
  for (const id of PRESET_IDS) {
    const p = PRESETS[id];
    if (FIELDS.every((f) => p[f] === s[f])) return id;
  }
  return 'custom';
}

/** Encode lang and inputs to a hash string without the leading '#'. */
export function encodeHash(state, lang) {
  const s = sanitizeInputs(state);
  const params = new URLSearchParams();
  params.set('lang', normalizeLang(lang));
  for (const f of FIELDS) params.set(SHORT[f], String(s[f]));
  return params.toString();
}

/**
 * Decode a location hash. Returns { lang, state, hasState }. Garbage is ignored and
 * missing fields fall back to the starting preset, so a hostile hash can only pick valid values.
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
  for (const f of FIELDS) {
    const v = params.get(SHORT[f]);
    if (v !== null) {
      hasState = true;
      base[f] = f === 'roomType' || f === 'cleanerType' || f === 'outdoorPm25' ? v : Number(v);
    }
  }
  return { lang, state: sanitizeInputs(base), hasState };
}
