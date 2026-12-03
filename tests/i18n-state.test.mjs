import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, LANGS, t, placeholders, normalizeLang, formatNumber, formatMoney, formatDate, formatStudentCount } from '../js/i18n.mjs';
import { CATEGORY_KEYS, formatPm25PlainDecimal } from '../js/epa-aqi.mjs';
import { ROOM_TYPES, CLEANER_TYPES, planClassroom } from '../js/box-model.mjs';
import { PRESETS, PRESET_IDS, presetFor, encodeHash, decodeHash, DEMO_PRESET, START_PRESET } from '../js/state.mjs';
import { runSelfTest } from '../js/self-check.mjs';

const ROOT = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const en = STRINGS.en;
const es = STRINGS.es;

test('English and Spanish have exactly the same keys', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(es).sort());
});

test('no string is empty in either language', () => {
  for (const L of LANGS) for (const [k, v] of Object.entries(STRINGS[L])) assert.ok(v.trim().length > 0, `${L} ${k}`);
});

test('every key has the same placeholders in both languages', () => {
  for (const k of Object.keys(en)) assert.deepEqual(placeholders(es[k]), placeholders(en[k]), k);
});

test('Spanish is actually translated, not copied', () => {
  const sameAllowed = new Set(['unit.pm', 'out3.units', 'sheet.cleaners']);
  const copied = Object.keys(en).filter((k) => en[k] === es[k] && !sameAllowed.has(k));
  assert.deepEqual(copied, []);
});

test('every AQI category has a name and four decision strings', () => {
  for (const k of CATEGORY_KEYS) {
    for (const part of ['headline', 'general', 'sensitive', 'athletics']) {
      assert.ok(en[`decision.${k}.${part}`], `${k} ${part}`);
    }
    assert.ok(en[`category.${k}`]);
  }
});

test('every room type, cleaner type and preset has a label', () => {
  for (const k of Object.keys(ROOM_TYPES)) assert.ok(en[`room.${k}`]);
  for (const k of Object.keys(CLEANER_TYPES)) assert.ok(en[`cleaner.${k}`]);
  for (const k of [...PRESET_IDS, 'custom']) assert.ok(en[`preset.${k}`]);
});

test('every data-i18n key in the page exists', () => {
  const html = read('index.html');
  const keys = [...html.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 40);
  for (const k of keys) assert.ok(Object.prototype.hasOwnProperty.call(en, k), k);
});

test('every literal t() key in app code exists', () => {
  const js = read('js/app.mjs');
  const keys = [...js.matchAll(/t\(L, '([a-zA-Z0-9_.]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 20);
  for (const k of keys) assert.ok(Object.prototype.hasOwnProperty.call(en, k), k);
});

test('the four required honesty labels are exact in English', () => {
  assert.equal(en['honesty.model'], 'Modeled projection, not a live sensor feed.');
  assert.equal(en['honesty.medical'], 'Screening aid only; not medical advice.');
  assert.equal(en['honesty.verify'], 'Verify emergency decisions against district policy and local public-health guidance.');
  assert.equal(en['honesty.sample'], 'Sample data are fixed demonstration data unless you enter new values.');
});

test('the honesty labels are translated in Spanish', () => {
  for (const k of ['honesty.model', 'honesty.medical', 'honesty.verify', 'honesty.sample']) assert.notEqual(es[k], en[k]);
});

test('the hero button reads exactly as specified', () => {
  assert.equal(en['demo.button'], 'Run wildfire classroom demo');
});

// Built from char codes so this source file itself stays free of the dash characters.
const DASHES = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);

test('no string contains an em or en dash', () => {
  for (const L of LANGS) for (const [k, v] of Object.entries(STRINGS[L])) assert.ok(!DASHES.test(v), `${L} ${k}`);
});

test('no string carries markup that could be read as HTML', () => {
  for (const L of LANGS) for (const [k, v] of Object.entries(STRINGS[L])) assert.ok(!/[<>]/.test(v), `${L} ${k}`);
});

test('t fills placeholders and leaves unknown ones visible', () => {
  assert.equal(t('en', 'out3.range', { low: '$1', high: '$2' }), '$1 to $2');
  assert.equal(t('es', 'out3.range', { low: '$1', high: '$2' }), '$1 a $2');
  assert.equal(t('en', 'out3.range', { low: '$1' }), '$1 to {high}');
});

test('t returns the key for a missing key and falls back to English for an unknown language', () => {
  assert.equal(t('en', 'no.such.key'), 'no.such.key');
  assert.equal(t('fr', 'app.title'), 'School Air Action Planner');
  assert.equal(normalizeLang('xx'), 'en');
  assert.equal(normalizeLang('es'), 'es');
});

test('t does not treat placeholder values as patterns', () => {
  assert.equal(t('en', 'out3.atLeast', { v: '$& {v}' }), 'at least $& {v}');
});

test('number and money formats are locale aware and never print NaN', () => {
  assert.equal(formatNumber('en', 1234.56, 1), '1,234.6');
  assert.equal(formatNumber('en', NaN, 1), '0.0');
  assert.equal(formatMoney('en', 520), '$520');
  assert.equal(formatMoney('en', 16), '$16.00');
  assert.equal(formatMoney('en', Infinity), '$0.00');
  assert.ok(formatMoney('es', 520).includes('520'));
});

test('date format handles invalid dates', () => {
  assert.ok(formatDate('en', new Date('nope')).length > 0);
  assert.ok(formatDate('es', new Date(Date.UTC(2026, 10, 25, 12))).includes('2026'));
});

test('presets are valid states that sanitize to themselves', () => {
  for (const id of PRESET_IDS) assert.equal(presetFor(PRESETS[id]), id);
});

test('demo preset is a very unhealthy wildfire spike in a portable room', () => {
  const p = PRESETS[DEMO_PRESET];
  assert.equal(p.roomType, 'portable');
  assert.equal(p.students, 30);
  assert.equal(planClassroom(p).outdoor.key, 'very_unhealthy');
});

test('the page starts on the clear-day preset so the demo click visibly changes everything', () => {
  assert.equal(START_PRESET, 'clear');
  assert.equal(planClassroom(PRESETS.clear).outdoor.key, 'good');
});

test('preset names contain no city name', () => {
  for (const L of LANGS) for (const id of [...PRESET_IDS, 'custom']) assert.ok(!/san antonio|dallas|austin|texas/i.test(STRINGS[L][`preset.${id}`]));
});

test('an edited state is Custom', () => {
  assert.equal(presetFor({ ...PRESETS.wildfire, cleanerCount: 3 }), 'custom');
});

test('hash round trip keeps every field and the language', () => {
  for (const id of PRESET_IDS) {
    for (const L of LANGS) {
      const d = decodeHash(`#${encodeHash(PRESETS[id], L)}`);
      assert.equal(d.lang, L);
      assert.equal(d.hasState, true);
      assert.deepEqual(d.state, { ...PRESETS[id] });
    }
  }
});

test('plain-decimal PM2.5 formatting trims zeros and never uses scientific notation', () => {
  const cases = [
    [0.0000001, '0.0000001'],
    [0.0000000001, '0.0000000001'],
    [1e-12, '0.000000000001'],
    [0, '0'],
    ['0.0', '0'],
    ['6.2000', '6.2'],
    [35.4, '35.4'],
    [500, '500'],
  ];
  for (const [raw, expected] of cases) {
    const formatted = formatPm25PlainDecimal(raw);
    assert.equal(formatted, expected, String(raw));
    assert.ok(!/[eE]/.test(formatted), String(raw));
  }
  const subnormal = formatPm25PlainDecimal(Number.MIN_VALUE);
  assert.ok(subnormal.startsWith('0.') && subnormal.endsWith('5') && !/[eE]/.test(subnormal));
  assert.equal(Number(subnormal), Number.MIN_VALUE);
  for (const raw of ['1e-7', '500.1', 1e12, NaN, Infinity, -0]) assert.equal(formatPm25PlainDecimal(raw), null, String(raw));
});

test('hash PM2.5 round trip always uses plain decimal notation', () => {
  const cases = [
    [0.0000001, '0.0000001'],
    [0.0000000001, '0.0000000001'],
    [1e-12, '0.000000000001'],
    [0, '0'],
    [6.2, '6.2'],
    [35.4, '35.4'],
    [500, '500'],
  ];
  for (const [pm, expected] of cases) {
    for (const L of LANGS) {
      const hash = encodeHash({ ...PRESETS.clear, outdoorPm25: pm }, L);
      const pmParam = new URLSearchParams(hash).get('pm');
      assert.equal(pmParam, expected, `${pm} in ${L}`);
      assert.ok(!/[eE]/.test(pmParam), `${pm} in ${L}`);
      const decoded = decodeHash(`#${hash}`);
      assert.equal(decoded.state.outdoorPm25, pm, `${pm} in ${L}`);
      assert.equal(planClassroom(decoded.state).inputValid, true, `${pm} in ${L}`);
      const rewritten = new URLSearchParams(encodeHash(decoded.state, L)).get('pm');
      assert.equal(rewritten, expected, `${pm} in ${L}`);
    }
  }
});

test('hostile hash values are sanitized without making invalid PM2.5 valid', () => {
  const d = decodeHash('#lang=<script>&pm=1e99&room=<img>&area=-5&ceil=NaN&kids=Infinity&unit=__proto__&n=999');
  assert.equal(d.lang, null);
  assert.equal(d.state.outdoorPm25, '1e99');
  assert.equal(d.state.roomType, 'standard');
  assert.equal(d.state.areaSqFt, 100);
  assert.equal(d.state.students, 500);
  assert.equal(d.state.cleanerType, 'cr_box');
  assert.equal(d.state.cleanerCount, 6);
});

test('explicit invalid hash PM2.5 values stay invalid', () => {
  for (const raw of ['-4', '', 'NaN', 'Infinity', '501']) {
    const d = decodeHash(`#lang=en&pm=${raw}`);
    assert.equal(d.hasState, true);
    assert.equal(planClassroom(d.state).inputValid, false);
  }
  assert.equal(planClassroom(decodeHash('#lang=en&pm=0').state).inputValid, true);
});

test('empty or junk hash gives the starting state and no language', () => {
  for (const h of ['', '#', '#%%%', null, undefined, 42]) {
    const d = decodeHash(h);
    assert.equal(d.lang, null);
    assert.equal(d.hasState, false);
    assert.equal(d.state.outdoorPm25, PRESETS.clear.outdoorPm25);
  }
});

test('a language-only hash carries no state', () => {
  const d = decodeHash('#lang=es');
  assert.equal(d.lang, 'es');
  assert.equal(d.hasState, false);
});

test('language-only hashes keep the clear-day sample valid', () => {
  for (const L of LANGS) {
    const d = decodeHash(`#lang=${L}`);
    assert.equal(d.state.outdoorPm25, PRESETS.clear.outdoorPm25);
    assert.equal(planClassroom(d.state).inputValid, true);
    assert.equal(planClassroom(d.state).outdoor.pm25, 6.2);
  }
});

test('scenario hashes without pm keep PM2.5 missing in English and Spanish', () => {
  for (const L of LANGS) {
    const d = decodeHash(`#lang=${L}&room=gym&n=2`);
    assert.equal(d.lang, L);
    assert.equal(d.hasState, true);
    assert.equal(d.state.outdoorPm25, '');
    assert.equal(planClassroom(d.state).inputValid, false);
    assert.equal(planClassroom(d.state).outdoor.invalidReason, 'missing');
  }
});

test('other scenario parameter names without pm also withhold results', () => {
  for (const param of ['preset=wildfire', 'students=30', 'sqft=6000', 'cleaner=cr_box']) {
    const d = decodeHash(`#lang=en&${param}`);
    assert.equal(d.hasState, true, param);
    assert.equal(d.state.outdoorPm25, '', param);
    assert.equal(planClassroom(d.state).inputValid, false, param);
  }
});

test('very long hashes are cut before parsing', () => {
  const d = decodeHash(`#lang=es&${'x='.repeat(5000)}`);
  assert.equal(d.lang, 'es');
});


test('student counts use singular and plural correctly in English and Spanish', () => {
  assert.equal(formatStudentCount('en', 1), '1 student');
  assert.equal(formatStudentCount('en', 30), '30 students');
  assert.equal(formatStudentCount('es', 1), '1 estudiante');
  assert.equal(formatStudentCount('es', 30), '30 estudiantes');
});

test('activity guidance follows EPA school flag program limits in both languages', () => {
  for (const L of LANGS) {
    const d = STRINGS[L];
    assert.ok(/optional local precaution|precaución local opcional/.test(d['decision.moderate.athletics']));
    assert.ok(/not automatically required|No se exige automáticamente/.test(d['decision.usg.sensitive']));
    assert.ok(/Consider moving|Considere mover/.test(d['decision.unhealthy.athletics']));
    assert.ok(/cooled and ventilated|frescos y ventilados/.test(d['decision.very_unhealthy.general']));
    assert.ok(/district decisions, not EPA mandates|corresponde al distrito, no es un mandato de la EPA/.test(d['decision.hazardous.athletics']));
    assert.ok(/all children|todos los niños/.test(d['decision.hazardous.general']));
  }
});

test('orange and red asthma guidance names quick-relief medicine and symptom action in both languages', () => {
  for (const key of ['decision.usg.sensitive', 'decision.unhealthy.sensitive']) {
    assert.ok(STRINGS.en[key].includes('take action if they appear'), key);
    assert.ok(STRINGS.en[key].includes('keep quick-relief medicine handy'), key);
    assert.ok(STRINGS.es[key].includes('tome medidas si aparecen'), key);
    assert.ok(STRINGS.es[key].includes('tener a mano medicamentos de acción rápida'), key);
  }
});

test('indoor target labels never reuse outdoor AQI category names', () => {
  for (const L of LANGS) {
    for (const k of ['out2.targetMet', 'out2.targetAbove', 'out2.targetMiss', 'out2.targetLine', 'out3.target']) {
      assert.ok(/modeled|modelad/i.test(STRINGS[L][k]), `${L} ${k}`);
      assert.ok(!/^(Good|Moderate|Buena|Moderada),? 9\.0$/.test(STRINGS[L][k]));
    }
  }
});

test('in-page self-test passes every check', () => {
  const r = runSelfTest();
  assert.equal(r.pass, r.total);
  assert.ok(r.total >= 15);
});

test('self-test is deterministic across runs', () => {
  assert.deepEqual(runSelfTest(), runSelfTest());
});
