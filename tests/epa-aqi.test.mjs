import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PM25_BREAKPOINTS_2024, CATEGORY_KEYS, CATEGORY_MARKERS, PM25_INPUT_MAX, pm25ToAqi, categoryFor,
  sanitizePm25, truncateToTenths, outdoorDecision, sliderToPm25, pm25ToSlider, SLIDER_MAX, SLIDER_EDGES_PM,
} from '../js/epa-aqi.mjs';

// EPA 2024 revised PM2.5 table, written out independently of the module's integer-tenths storage.
const EPA_2024 = [
  { key: 'good', cLo: 0.0, cHi: 9.0, iLo: 0, iHi: 50 },
  { key: 'moderate', cLo: 9.1, cHi: 35.4, iLo: 51, iHi: 100 },
  { key: 'usg', cLo: 35.5, cHi: 55.4, iLo: 101, iHi: 150 },
  { key: 'unhealthy', cLo: 55.5, cHi: 125.4, iLo: 151, iHi: 200 },
  { key: 'very_unhealthy', cLo: 125.5, cHi: 225.4, iLo: 201, iHi: 300 },
  { key: 'hazardous', cLo: 225.5, cHi: 325.4, iLo: 301, iHi: 500 },
];

test('module table matches the EPA 2024 revised PM2.5 breakpoints', () => {
  assert.equal(PM25_BREAKPOINTS_2024.length, 6);
  PM25_BREAKPOINTS_2024.forEach((bp, i) => {
    assert.equal(bp.key, EPA_2024[i].key);
    assert.equal(bp.lo10 / 10, EPA_2024[i].cLo);
    assert.equal(bp.hi10 / 10, EPA_2024[i].cHi);
    assert.equal(bp.iLo, EPA_2024[i].iLo);
    assert.equal(bp.iHi, EPA_2024[i].iHi);
  });
});

test('categories are contiguous with no 0.1 gap and no overlap', () => {
  for (let i = 1; i < PM25_BREAKPOINTS_2024.length; i += 1) {
    assert.equal(PM25_BREAKPOINTS_2024[i].lo10, PM25_BREAKPOINTS_2024[i - 1].hi10 + 1);
    assert.equal(PM25_BREAKPOINTS_2024[i].iLo, PM25_BREAKPOINTS_2024[i - 1].iHi + 1);
  }
});

for (const bp of EPA_2024) {
  test(`${bp.key}: lower edge ${bp.cLo} gives AQI ${bp.iLo}`, () => {
    const r = pm25ToAqi(bp.cLo);
    assert.equal(r.key, bp.key);
    assert.equal(r.aqi, bp.iLo);
  });
  test(`${bp.key}: upper edge ${bp.cHi} gives AQI ${bp.iHi}`, () => {
    const r = pm25ToAqi(bp.cHi);
    assert.equal(r.key, bp.key);
    assert.equal(r.aqi, bp.iHi);
  });
  test(`${bp.key}: ${bp.cHi} plus 0.05 truncates back into ${bp.key}`, () => {
    assert.equal(pm25ToAqi(bp.cHi + 0.05).key, bp.key);
  });
}

const steps = [[9.0, 9.1, 'good', 'moderate'], [35.4, 35.5, 'moderate', 'usg'], [55.4, 55.5, 'usg', 'unhealthy'],
  [125.4, 125.5, 'unhealthy', 'very_unhealthy'], [225.4, 225.5, 'very_unhealthy', 'hazardous']];
for (const [a, b, ka, kb] of steps) {
  test(`boundary ${a} | ${b} flips ${ka} to ${kb}`, () => {
    assert.equal(categoryFor(a), ka);
    assert.equal(categoryFor(b), kb);
  });
}

test('every tenth from 0.0 to 500.0 maps to the category holding that tenth', () => {
  for (let i = 0; i <= 5000; i += 1) {
    const v = i / 10;
    const r = pm25ToAqi(v);
    const expect = EPA_2024.find((bp) => i >= Math.round(bp.cLo * 10) && i <= Math.round(bp.cHi * 10));
    if (expect) {
      assert.equal(r.key, expect.key, `at ${v}`);
      assert.equal(r.beyondIndex, false, `at ${v}`);
    } else {
      assert.equal(r.beyondIndex, true, `at ${v}`);
    }
    assert.equal(r.pm25, v, `pm25 echo at ${v}`);
  }
});

test('AQI never decreases as PM2.5 rises across the full input range', () => {
  let prev = -1;
  for (let i = 0; i <= 5000; i += 1) {
    const a = pm25ToAqi(i / 10).aqi;
    assert.ok(a >= prev, `drop at ${i / 10}`);
    prev = a;
  }
});

test('AQI stays inside 0 to 500 for any valid input', () => {
  for (let i = 0; i <= 5000; i += 7) {
    const a = pm25ToAqi(i / 10).aqi;
    assert.ok(a >= 0 && a <= 500);
  }
});

test('325.4 is the top of Hazardous at AQI 500', () => {
  const r = pm25ToAqi(325.4);
  assert.equal(r.aqi, 500);
  assert.equal(r.beyondIndex, false);
});

test('325.5 is beyond the AQI scale and capped at 500', () => {
  const r = pm25ToAqi(325.5);
  assert.equal(r.aqi, 500);
  assert.equal(r.beyondIndex, true);
  assert.equal(r.key, 'hazardous');
});

test('slider maximum 500 is beyond index and hazardous', () => {
  const r = pm25ToAqi(500);
  assert.equal(r.beyondIndex, true);
  assert.equal(r.level, 5);
});

test('concentrations are truncated, not rounded, to 0.1', () => {
  assert.equal(pm25ToAqi(9.09).pm25, 9.0);
  assert.equal(pm25ToAqi(9.09).key, 'good');
  assert.equal(pm25ToAqi(35.49).key, 'moderate');
  assert.equal(pm25ToAqi(55.499).key, 'usg');
  assert.equal(pm25ToAqi(125.45).key, 'unhealthy');
});

test('truncateToTenths absorbs binary float error at every category start', () => {
  for (const v of [9.1, 35.5, 55.5, 125.5, 225.5, 325.5, 0.3, 0.7, 1.1]) {
    assert.equal(truncateToTenths(v), Math.round(v * 10));
  }
});

test('truncation never rounds a hair below a tenth barrier up into the next category', () => {
  assert.equal(truncateToTenths(4.999999999), 49);
  assert.equal(truncateToTenths(35.499999999), 354);
  assert.equal(truncateToTenths(35.49999999999999), 354);
  assert.equal(truncateToTenths(55.499999999), 554);
  assert.equal(pm25ToAqi(4.999999999).pm25, 4.9);
  assert.equal(pm25ToAqi(4.999999999).key, 'good');
  assert.equal(pm25ToAqi(35.499999999).pm25, 35.4);
  assert.equal(pm25ToAqi(35.499999999).key, 'moderate');
  assert.equal(pm25ToAqi(55.499999999).key, 'usg');
});

test('interior AQI values follow the linear EPA formula with rounding', () => {
  // 12.0 in Moderate: (100 - 51) / (35.4 - 9.1) * (12.0 - 9.1) + 51 = 56.40
  assert.equal(pm25ToAqi(12.0).aqi, 56);
  // 100.0 in Unhealthy: (200 - 151) / (125.4 - 55.5) * (100.0 - 55.5) + 151 = 182.19
  assert.equal(pm25ToAqi(100.0).aqi, 182);
  // 148.6 in Very Unhealthy: (300 - 201) / (225.4 - 125.5) * (148.6 - 125.5) + 201 = 223.89
  assert.equal(pm25ToAqi(148.6).aqi, 224);
  // 4.5 in Good: 50 / 9 * 4.5 = 25
  assert.equal(pm25ToAqi(4.5).aqi, 25);
});

const badInputs = [
  ['NaN', NaN], ['undefined', undefined], ['null', null], ['empty string', ''], ['blank string', '   '],
  ['true', true], ['object', {}], ['array', [5]], ['negative', -3], ['-Infinity', -Infinity],
  ['text', 'smoke'], ['+Infinity', Infinity], ['above the input ceiling', 500.1], ['huge', 1e12],
];
for (const [name, raw] of badInputs) {
  test(`invalid input ${name} is rejected, never normalized to a category`, () => {
    const s = sanitizePm25(raw);
    assert.equal(s.valid, false);
    assert.equal(s.value, null);
    const r = pm25ToAqi(raw);
    assert.equal(r.pm25, null);
    assert.equal(r.aqi, null);
    assert.equal(r.key, null);
    assert.equal(r.inputValid, false);
  });
}

test('invalid decision output carries no guidance keys or indoor flags', () => {
  for (const raw of [-4, '', NaN, Infinity, 501]) {
    const d = outdoorDecision(raw);
    assert.equal(d.inputValid, false);
    assert.equal(d.headlineKey, null);
    assert.equal(d.recessIndoors, false);
    assert.equal(d.sensitiveIndoors, false);
    assert.equal(d.emergencyCheck, false);
  }
});

test('numeric strings are accepted', () => {
  const r = pm25ToAqi('35.5');
  assert.equal(r.aqi, 101);
  assert.equal(r.inputValid, true);
});

test('non-decimal numeric string literals are invalid', () => {
  for (const raw of ['0x0', '0x2a', '0b1010', '0o10', '1e2', '-0']) {
    const s = sanitizePm25(raw);
    assert.equal(s.valid, false, raw);
    assert.equal(s.value, null, raw);
    assert.equal(pm25ToAqi(raw).inputValid, false, raw);
  }
  assert.equal(sanitizePm25(-0).valid, false);
});

test('decimal zero spellings remain valid', () => {
  for (const raw of ['0', '0.0', '.0', '0.', ' 0 ']) {
    const s = sanitizePm25(raw);
    assert.equal(s.valid, true, raw);
    assert.equal(s.value, 0, raw);
    assert.equal(pm25ToAqi(raw).aqi, 0, raw);
  }
});

test('zero is valid Good with AQI 0', () => {
  const r = pm25ToAqi(0);
  assert.equal(r.aqi, 0);
  assert.equal(r.inputValid, true);
});

test('category keys and markers line up with the table', () => {
  assert.deepEqual([...CATEGORY_KEYS], EPA_2024.map((b) => b.key));
  assert.deepEqual(CATEGORY_MARKERS.map((m) => m.pm25), EPA_2024.map((b) => b.cLo));
});

const flags = [
  [5, false, false, false], [20, false, false, false], [40, false, false, false],
  [80, false, false, false], [150, true, true, false], [250, true, true, true], [500, true, true, true],
];
for (const [pm, recess, sens, emerg] of flags) {
  test(`decision flags at ${pm} ug/m3`, () => {
    const d = outdoorDecision(pm);
    assert.equal(d.recessIndoors, recess);
    assert.equal(d.sensitiveIndoors, sens);
    assert.equal(d.emergencyCheck, emerg);
  });
}

test('decision returns i18n keys for its own category', () => {
  const d = outdoorDecision(148.6);
  assert.equal(d.headlineKey, 'decision.very_unhealthy.headline');
  assert.equal(d.generalKey, 'decision.very_unhealthy.general');
  assert.equal(d.sensitiveKey, 'decision.very_unhealthy.sensitive');
  assert.equal(d.athleticsKey, 'decision.very_unhealthy.athletics');
  assert.equal(d.categoryKey, 'category.very_unhealthy');
});

test('slider ends map to 0 and 500', () => {
  assert.equal(sliderToPm25(0), 0);
  assert.equal(sliderToPm25(SLIDER_MAX), PM25_INPUT_MAX);
  assert.equal(sliderToPm25(-5), 0);
  assert.equal(sliderToPm25(SLIDER_MAX + 50), PM25_INPUT_MAX);
  assert.equal(sliderToPm25(NaN), 0);
});

test('slider gives each category an equal share of the track', () => {
  SLIDER_EDGES_PM.forEach((edge, i) => assert.ok(Math.abs(pm25ToSlider(edge) - i * 100) < 1e-9));
});

test('slider to PM2.5 is monotonic', () => {
  let prev = -1;
  for (let p = 0; p <= SLIDER_MAX; p += 1) {
    const v = sliderToPm25(p);
    assert.ok(v >= prev);
    prev = v;
  }
});

test('slider round trip lands within one step', () => {
  for (const pm of [0, 4.2, 9.0, 12, 35.4, 60, 148.6, 300, 450, 500]) {
    const back = sliderToPm25(Math.round(pm25ToSlider(pm)));
    assert.ok(Math.abs(back - pm) <= 1.8, `${pm} came back as ${back}`);
  }
});
