/**
 * Deterministic in-page self-test. Same engine the page uses, fixed inputs, fixed answers.
 */

import { pm25ToAqi } from './epa-aqi.mjs';
import { planClassroom, steadyStateIndoor, budgetFor } from './box-model.mjs';
import { STRINGS } from './i18n.mjs';
import { PRESETS, decodeHash, encodeHash } from './state.mjs';

const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

export function runSelfTest() {
  const wildfire = planClassroom(PRESETS.wildfire);
  const enKeys = Object.keys(STRINGS.en).sort().join('|');
  const esKeys = Object.keys(STRINGS.es).sort().join('|');
  const checks = [
    ['AQI 9.0 is Good 50', () => pm25ToAqi(9.0).key === 'good' && pm25ToAqi(9.0).aqi === 50],
    ['AQI 9.1 is Moderate 51', () => pm25ToAqi(9.1).key === 'moderate' && pm25ToAqi(9.1).aqi === 51],
    ['AQI 35.5 is USG 101', () => pm25ToAqi(35.5).aqi === 101],
    ['AQI 55.5 is Unhealthy 151', () => pm25ToAqi(55.5).aqi === 151],
    ['AQI 125.5 is Very Unhealthy 201', () => pm25ToAqi(125.5).aqi === 201],
    ['AQI 225.5 is Hazardous 301', () => pm25ToAqi(225.5).aqi === 301],
    ['AQI above 325.4 is beyond index', () => pm25ToAqi(400).beyondIndex === true],
    ['NaN input never becomes a category', () => pm25ToAqi(NaN).aqi === null && pm25ToAqi(NaN).inputValid === false],
    ['Steady state with no removal equals P times outdoor share', () => near(steadyStateIndoor(100, 1, 0), 80 / 1.2, 0.01)],
    ['Wildfire demo baseline indoor PM2.5', () => near(wildfire.baseline.indoorPm25, 69.93)],
    ['Wildfire demo with two boxes', () => near(wildfire.withCleaners.indoorPm25, 13.03)],
    ['Wildfire demo recommends four boxes', () => wildfire.recommended.count === 4 && !wildfire.recommended.capped],
    ['Budget for four boxes', () => budgetFor('cr_box', 4, 30).upfrontLow === 280 && budgetFor('cr_box', 4, 30).upfrontHigh === 520],
    ['English and Spanish keys match', () => enKeys === esKeys],
    ['Hash round trip', () => decodeHash(encodeHash(PRESETS.haze, 'es')).state.outdoorPm25 === 38.2],
  ];
  const results = checks.map(([name, fn]) => {
    let pass = false;
    try { pass = fn() === true; } catch { pass = false; }
    return { name, pass };
  });
  return { results, pass: results.filter((r) => r.pass).length, total: results.length };
}
