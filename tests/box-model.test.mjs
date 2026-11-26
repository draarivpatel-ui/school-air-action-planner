import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PENETRATION_FACTOR, DEPOSITION_ACH, TARGET_CLEAN_ACH, TARGET_INDOOR_PM25, MAX_RECOMMENDED_UNITS,
  ROOM_TYPES, CLEANER_TYPES, LIMITS, clampNumber, sanitizeInputs, cleanerAch, steadyStateIndoor,
  decayCurve, minutesTo90, recommendUnits, budgetFor, planClassroom, meetsTargets,
} from '../js/box-model.mjs';

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('steady state matches the hand-derived mass balance', () => {
  // P a Cout / (a + k + e) = 0.8 * 1.0 * 100 / (1.0 + 0.2 + 2.0) = 25
  close(steadyStateIndoor(100, 1.0, 2.0), 25);
});

test('steady state with no filtration is the infiltration-only level', () => {
  close(steadyStateIndoor(50, 0.5, 0), (PENETRATION_FACTOR * 0.5 * 50) / (0.5 + DEPOSITION_ACH));
});

test('steady state is linear in outdoor PM2.5', () => {
  close(steadyStateIndoor(200, 0.6, 3) / steadyStateIndoor(100, 0.6, 3), 2);
});

test('steady state of zero outdoor PM2.5 is zero', () => {
  assert.equal(steadyStateIndoor(0, 1, 5), 0);
});

test('negative extra clean air is ignored, not allowed to raise indoor PM2.5', () => {
  close(steadyStateIndoor(100, 1, -5), steadyStateIndoor(100, 1, 0));
});

test('indoor PM2.5 never exceeds outdoor in the model', () => {
  for (const a of [0.1, 0.5, 1, 3, 10]) assert.ok(steadyStateIndoor(100, a, 0) < 100);
});

test('cleaner ACH is N * CADR * 60 / V', () => {
  close(cleanerAch(380, 2, 6144), (2 * 380 * 60) / 6144);
});

test('cleaner ACH guards zero, negative and missing values', () => {
  assert.equal(cleanerAch(380, 0, 6144), 0);
  assert.equal(cleanerAch(380, 2, 0), 0);
  assert.equal(cleanerAch(0, 2, 6144), 0);
  assert.equal(cleanerAch(380, -1, 6144), 0);
  assert.equal(cleanerAch(NaN, 2, 6144), 0);
  assert.equal(cleanerAch(380, 2, NaN), 0);
});

test('decay curve starts at the no-cleaner level and approaches the new level', () => {
  const c = decayCurve(70, 13, 9.1);
  close(c[0].pm25, 70);
  assert.ok(Math.abs(c[c.length - 1].pm25 - 13) < 0.01);
  assert.equal(c[0].minute, 0);
  assert.equal(c[c.length - 1].minute, 120);
});

test('decay curve falls monotonically when cleaners lower the level', () => {
  const c = decayCurve(70, 13, 9.1);
  for (let i = 1; i < c.length; i += 1) assert.ok(c[i].pm25 <= c[i - 1].pm25);
});

test('decay curve follows the exponential solution at 30 minutes', () => {
  const c = decayCurve(60, 10, 4);
  const at30 = c.find((p) => p.minute === 30).pm25;
  close(at30, 10 + 50 * Math.exp(-2), 1e-9);
});

test('minutes to 90 percent is ln(10) / L hours', () => {
  close(minutesTo90(4), (Math.log(10) / 4) * 60);
  assert.equal(minutesTo90(0), null);
  assert.equal(minutesTo90(-1), null);
  assert.equal(minutesTo90(NaN), null);
});

test('clampNumber handles every hostile input', () => {
  assert.equal(clampNumber(NaN, 0, 10, 5), 5);
  assert.equal(clampNumber(Infinity, 0, 10, 5), 10);
  assert.equal(clampNumber(-Infinity, 0, 10, 5), 0);
  assert.equal(clampNumber('', 0, 10, 5), 5);
  assert.equal(clampNumber(null, 0, 10, 5), 5);
  assert.equal(clampNumber(undefined, 0, 10, 5), 5);
  assert.equal(clampNumber(true, 0, 10, 5), 5);
  assert.equal(clampNumber({}, 0, 10, 5), 5);
  assert.equal(clampNumber('7', 0, 10, 5), 7);
  assert.equal(clampNumber(99, 0, 10, 5), 10);
  assert.equal(clampNumber(-99, 0, 10, 5), 0);
});

test('sanitizeInputs fills a full default state from nothing', () => {
  for (const raw of [undefined, null, 42, 'x', [], {}]) {
    const s = sanitizeInputs(raw);
    assert.equal(s.roomType, 'standard');
    assert.equal(s.cleanerType, 'cr_box');
    assert.equal(s.areaSqFt, ROOM_TYPES.standard.areaSqFt);
    assert.equal(s.cleanerCount, 0);
    for (const v of Object.values(s)) if (typeof v === 'number') assert.ok(Number.isFinite(v));
  }
});

test('unknown or prototype room and cleaner ids fall back safely', () => {
  const s = sanitizeInputs({ roomType: '__proto__', cleanerType: 'constructor' });
  assert.equal(s.roomType, 'standard');
  assert.equal(s.cleanerType, 'cr_box');
});

test('room fields clamp to their limits', () => {
  const s = sanitizeInputs({ areaSqFt: 1e9, ceilingFt: -4, students: 0 });
  assert.equal(s.areaSqFt, LIMITS.areaSqFt.max);
  assert.equal(s.ceilingFt, LIMITS.ceilingFt.min);
  assert.equal(s.students, LIMITS.students.min);
});

test('cleaner count is an integer from 0 to 6', () => {
  assert.equal(sanitizeInputs({ cleanerCount: 2.6 }).cleanerCount, 3);
  assert.equal(sanitizeInputs({ cleanerCount: 99 }).cleanerCount, 6);
  assert.equal(sanitizeInputs({ cleanerCount: -2 }).cleanerCount, 0);
  assert.equal(sanitizeInputs({ cleanerCount: NaN }).cleanerCount, 0);
});

test('outdoor PM2.5 keeps invalid input visible instead of normalizing it', () => {
  assert.equal(sanitizeInputs({ outdoorPm25: -10 }).outdoorPm25, -10);
  assert.equal(sanitizeInputs({ outdoorPm25: 9999 }).outdoorPm25, 9999);
  assert.equal(sanitizeInputs({ outdoorPm25: 'NaN' }).outdoorPm25, 'NaN');
  for (const raw of [-10, 9999, 'NaN', '', Infinity]) {
    const p = planClassroom({ outdoorPm25: raw });
    assert.equal(p.inputValid, false);
    assert.equal(p.baseline, null);
    assert.equal(p.recommended.count, null);
    assert.equal(p.budget, null);
  }
});

test('missing room numbers take the chosen room type defaults', () => {
  const s = sanitizeInputs({ roomType: 'gym' });
  assert.equal(s.areaSqFt, 6000);
  assert.equal(s.ceilingFt, 20);
  assert.equal(s.students, 120);
});

test('wildfire demo numbers: 69.9 off, 13.0 on, 81 percent lower', () => {
  const p = planClassroom({ outdoorPm25: 148.6, roomType: 'portable', areaSqFt: 768, ceilingFt: 8, students: 30, cleanerType: 'cr_box', cleanerCount: 2 });
  close(p.baseline.indoorPm25, (0.8 * 1.0 * 148.6) / 1.7, 1e-9);
  close(p.withCleaners.indoorPm25, (0.8 * 148.6) / (1.7 + (2 * 380 * 60) / 6144), 1e-9);
  assert.equal(Math.round(p.reductionPct), 81);
  assert.equal(p.volumeFt3, 6144);
});

test('wildfire demo: baseline is Unhealthy indoors, cleaners bring it to Moderate', () => {
  const p = planClassroom({ outdoorPm25: 148.6, roomType: 'portable', areaSqFt: 768, ceilingFt: 8, students: 30, cleanerType: 'cr_box', cleanerCount: 2 });
  assert.equal(p.baseline.aqi.key, 'unhealthy');
  assert.equal(p.withCleaners.aqi.key, 'moderate');
  assert.equal(p.outdoor.key, 'very_unhealthy');
});

test('more cleaners never raise indoor PM2.5', () => {
  let prev = Infinity;
  for (let n = 0; n <= 6; n += 1) {
    const v = planClassroom({ outdoorPm25: 120, roomType: 'standard', cleanerType: 'mid_hepa', cleanerCount: n }).withCleaners.indoorPm25;
    assert.ok(v <= prev);
    prev = v;
  }
});

test('a bigger room needs more air for the same result', () => {
  const small = planClassroom({ outdoorPm25: 100, roomType: 'standard', areaSqFt: 600, cleanerCount: 2 });
  const big = planClassroom({ outdoorPm25: 100, roomType: 'standard', areaSqFt: 1800, cleanerCount: 2 });
  assert.ok(big.withCleaners.indoorPm25 > small.withCleaners.indoorPm25);
});

test('eACH gain equals portable cleaner ACH', () => {
  const p = planClassroom({ outdoorPm25: 80, roomType: 'standard', cleanerType: 'commercial_hepa', cleanerCount: 2 });
  close(p.eachGain, p.withCleaners.portableAch);
  close(p.withCleaners.cleanAch, ROOM_TYPES.standard.hvacCleanAch + p.withCleaners.portableAch);
});

test('zero cleaners gives zero gain, zero reduction and no 90 percent time', () => {
  const p = planClassroom({ outdoorPm25: 80, cleanerCount: 0 });
  assert.equal(p.eachGain, 0);
  assert.equal(p.reductionPct, 0);
  assert.equal(p.minutesTo90, null);
});

test('zero outdoor PM2.5 gives zero indoor and zero reduction without dividing by zero', () => {
  const p = planClassroom({ outdoorPm25: 0, cleanerCount: 3 });
  assert.equal(p.baseline.indoorPm25, 0);
  assert.equal(p.reductionPct, 0);
});

test('recommendation is the smallest count that meets both targets', () => {
  for (const pm of [5, 20, 40, 90, 148.6, 200]) {
    for (const roomType of Object.keys(ROOM_TYPES)) {
      for (const cleanerType of Object.keys(CLEANER_TYPES)) {
        const input = { outdoorPm25: pm, roomType, cleanerType };
        const rec = recommendUnits(input);
        if (rec.capped) continue;
        const at = planClassroom({ ...input, cleanerCount: Math.min(rec.count, 6) });
        if (rec.count <= 6) assert.ok(meetsTargets(at.withCleaners), `${pm} ${roomType} ${cleanerType}`);
        if (rec.count > 0 && rec.count - 1 <= 6) {
          const below = planClassroom({ ...input, cleanerCount: rec.count - 1 });
          assert.ok(!meetsTargets(below.withCleaners), `${pm} ${roomType} ${cleanerType} n-1`);
        }
      }
    }
  }
});

test('wildfire demo recommends 4 Corsi-Rosenthal boxes', () => {
  const r = recommendUnits({ outdoorPm25: 148.6, roomType: 'portable', areaSqFt: 768, ceilingFt: 8, cleanerType: 'cr_box' });
  assert.deepEqual(r, { count: 4, capped: false });
});

test('unrounded 9.0683 ug/m3 fails the 9.0 target and 3 boxes are recommended', () => {
  const input = { outdoorPm25: 103.4, roomType: 'portable', areaSqFt: 768, ceilingFt: 8, cleanerType: 'cr_box' };
  const two = planClassroom({ ...input, cleanerCount: 2 });
  close(two.withCleaners.indoorPm25, 9.0683, 0.0001);
  assert.equal(meetsTargets(two.withCleaners), false);
  assert.equal(recommendUnits(input).count, 3);
});

test('clean day still sizes for 5 clean air changes per hour', () => {
  const p = planClassroom({ outdoorPm25: 2, roomType: 'standard', cleanerType: 'cr_box' });
  assert.ok(p.recommended.cleanAch >= TARGET_CLEAN_ACH);
  assert.ok(p.recommended.indoorPm25 <= TARGET_INDOOR_PM25);
});

test('gym at 500 ug/m3 is capped and says so instead of showing a false count', () => {
  const r = recommendUnits({ outdoorPm25: 500, roomType: 'gym', cleanerType: 'cr_box' });
  assert.equal(r.capped, true);
  assert.equal(r.count, MAX_RECOMMENDED_UNITS);
});

test('recommended count is never negative or fractional', () => {
  for (let pm = 0; pm <= 500; pm += 25) {
    const r = recommendUnits({ outdoorPm25: pm, roomType: 'portable', cleanerType: 'mid_hepa' });
    assert.ok(Number.isInteger(r.count) && r.count >= 0 && r.count <= MAX_RECOMMENDED_UNITS);
  }
});

test('budget is linear in unit count', () => {
  const one = budgetFor('mid_hepa', 1, 25);
  const three = budgetFor('mid_hepa', 3, 25);
  assert.equal(three.upfrontLow, 3 * one.upfrontLow);
  assert.equal(three.upfrontHigh, 3 * one.upfrontHigh);
  assert.equal(three.annualLow, 3 * one.annualLow);
  assert.equal(three.annualHigh, 3 * one.annualHigh);
});

test('budget for four boxes matches the catalog ranges', () => {
  const b = budgetFor('cr_box', 4, 30);
  assert.equal(b.upfrontLow, 280);
  assert.equal(b.upfrontHigh, 520);
  assert.equal(b.annualLow, 200);
  assert.equal(b.annualHigh, 400);
  assert.equal(b.firstYearLow, 480);
  assert.equal(b.firstYearHigh, 920);
  close(b.perStudentLow, 16);
  close(b.perStudentHigh, 920 / 30);
});

test('budget low is never above high for any cleaner type', () => {
  for (const id of Object.keys(CLEANER_TYPES)) {
    const b = budgetFor(id, 5, 20);
    assert.ok(b.upfrontLow <= b.upfrontHigh && b.annualLow <= b.annualHigh && b.perStudentLow <= b.perStudentHigh);
  }
});

test('budget guards zero students and bad counts', () => {
  const b = budgetFor('cr_box', 2, 0);
  assert.ok(Number.isFinite(b.perStudentLow));
  assert.equal(budgetFor('cr_box', NaN, 20).upfrontHigh, 0);
  assert.equal(budgetFor('cr_box', -3, 20).count, 0);
  assert.equal(budgetFor('nope', 1, 20).upfrontLow, CLEANER_TYPES.cr_box.unitLow);
});

test('zero units cost nothing', () => {
  const b = budgetFor('commercial_hepa', 0, 30);
  assert.equal(b.firstYearHigh, 0);
  assert.equal(b.perStudentHigh, 0);
});

test('catalog CADR and price ranges are positive and ordered', () => {
  for (const c of Object.values(CLEANER_TYPES)) {
    assert.ok(c.cadrCfm > 0 && c.unitLow > 0 && c.unitLow <= c.unitHigh && c.filterLow <= c.filterHigh);
  }
});

test('room presets sit inside the input limits', () => {
  for (const r of Object.values(ROOM_TYPES)) {
    assert.ok(r.areaSqFt >= LIMITS.areaSqFt.min && r.areaSqFt <= LIMITS.areaSqFt.max);
    assert.ok(r.ceilingFt >= LIMITS.ceilingFt.min && r.ceilingFt <= LIMITS.ceilingFt.max);
    assert.ok(r.outdoorAch > 0 && r.hvacCleanAch >= 0);
  }
});

test('plan never returns NaN or Infinity under a deterministic fuzz of hostile inputs', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pool = [NaN, Infinity, -Infinity, -1, 0, 1e9, '', 'abc', null, undefined, 3.7, 250, '42'];
  const walk = (o) => {
    if (typeof o === 'number') assert.ok(Number.isFinite(o));
    else if (o && typeof o === 'object') for (const v of Object.values(o)) walk(v);
  };
  for (let i = 0; i < 400; i += 1) {
    const pick = () => pool[Math.floor(rnd() * pool.length)];
    const p = planClassroom({
      outdoorPm25: pick(), areaSqFt: pick(), ceilingFt: pick(), students: pick(), cleanerCount: pick(),
      roomType: ['portable', 'standard', 'gym', 'x'][Math.floor(rnd() * 4)],
      cleanerType: ['cr_box', 'mid_hepa', 'commercial_hepa', 'y'][Math.floor(rnd() * 4)],
    });
    const { minutesTo90: m, ...rest } = p;
    walk(rest);
    assert.ok(m === null || Number.isFinite(m));
  }
});

test('curve has 25 points every 5 minutes for two hours', () => {
  const p = planClassroom({ outdoorPm25: 60, cleanerCount: 2 });
  assert.equal(p.curve.length, 25);
  assert.equal(p.curve[1].minute, 5);
});

test('gym chart endpoint is the true 120 minute value, distinct from steady state', () => {
  const p = planClassroom({ outdoorPm25: 500, roomType: 'gym', areaSqFt: 20000, ceilingFt: 40, students: 500, cleanerType: 'commercial_hepa', cleanerCount: 6 });
  close(p.withCleaners.indoorPm25, 134.00335, 0.0001);
  close(p.endpointPm25, 135.65414, 0.0001);
  close(p.curve[p.curve.length - 1].pm25, p.endpointPm25, 1e-12);
});
