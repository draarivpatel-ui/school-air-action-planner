'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const Core = require('../js/core.js');
const StressTest = require('../js/stress-test.js');
const SmokeDay = require('../js/smoke-day.js');
const MemoBuilder = require('../js/memo-builder.js');
const I18n = require('../js/i18n.js');

const NO_ACTION = { merv13: false, hepaUnits: 0, boxUnits: 0 };
const defaultPlan = () => Core.planCampus(Core.defaultScenario());
const close = (a, b, tolerance, label) => assert.ok(Math.abs(a - b) <= tolerance, `${label || ''} ${a} vs ${b}`);
const tFor = (lang) => (key, vars) => I18n.t(lang, key, vars);
const formatAction = () => 'action';

test('each smoke scenario outdoor value maps to the AQI its label names', () => {
  assert.deepEqual(SmokeDay.SCENARIOS.map((s) => s.key), ['moderate', 'heavy', 'severe']);
  assert.deepEqual(SmokeDay.SCENARIOS.map((s) => s.aqi), [150, 224, 300]);
  for (const s of SmokeDay.SCENARIOS) {
    assert.equal(Core.pm25ToAqi(s.outdoorPm25).aqi, s.aqi, s.key);
    assert.ok(I18n.t('en', `smokeDay.${s.key}`).endsWith(`AQI ${s.aqi}`), s.key);
    assert.ok(I18n.t('es', `smokeDay.${s.key}`).endsWith(`ICA ${s.aqi}`), s.key);
  }
  assert.equal(SmokeDay.DEFAULT_SCENARIO, 'heavy');
  assert.equal(SmokeDay.scenarioByKey('heavy').outdoorPm25, Core.defaultScenario().outdoorPm25);
  assert.equal(SmokeDay.scenarioByKey('unknown').key, 'heavy');
});

test('the 35.4 threshold is the exact top of the EPA Moderate range in core.js', () => {
  assert.equal(SmokeDay.THRESHOLD_MODERATE, Core.AQI_BREAKPOINTS.find((b) => b.key === 'moderate').highPm);
  assert.equal(SmokeDay.THRESHOLD_GOOD, Core.PM25_TARGET);
  assert.equal(Core.pm25ToAqi(35.4).key, 'moderate');
  assert.equal(Core.pm25ToAqi(35.5).key, 'usg');
});

test('the hourly solution satisfies the mass balance equation it is derived from', () => {
  /* Independent check: integrate dC/dt = P*a*Cout - k*C in small steps with the
     midpoint method and compare with the closed form at every hour. */
  for (const room of Core.defaultRooms()) {
    for (const action of [NO_ACTION, { merv13: true, hepaUnits: 1, boxUnits: 0 }]) {
      const course = SmokeDay.roomCourse(room, 148.6, action);
      const a = Core.ROOM_TYPES[room.type].outdoorAch;
      const k = a + Core.DEPOSITION_ACH + Core.mechanicalAch(room, action.merv13) + Core.portableAch(room, action);
      const rate = (c) => Core.PENETRATION_FACTOR * a * 148.6 - k * c;
      const steps = 4000;
      const dt = 1 / steps;
      let c = course.startPm25;
      for (let h = 1; h <= 8; h += 1) {
        for (let i = 0; i < steps; i += 1) c += dt * rate(c + (dt / 2) * rate(c));
        close(SmokeDay.pm25At(course, h), c, 1e-3, `${room.name} hour ${h}`);
      }
    }
  }
});

test('every room starts at its steady state for 9.0 outdoor air and approaches the smoke steady state', () => {
  const plan = defaultPlan();
  for (const row of SmokeDay.computeSmokeDay(plan, 'heavy').rooms) {
    for (const [side, action] of [['before', NO_ACTION], ['after', row.action]]) {
      const steady = Core.evaluateRoom(row.room, 148.6, action).indoorPm25;
      assert.equal(row[side].readings.length, 9);
      close(row[side].readings[0], Core.evaluateRoom(row.room, 9, action).indoorPm25, 1e-9, row.room.name);
      close(row[side].readings[8], steady, 0.2, row.room.name);
      assert.ok(row[side].peakPm25 <= steady + 1e-9, `${row.room.name} never overshoots`);
      for (let h = 0; h < 8; h += 1) assert.ok(row[side].readings[h + 1] >= row[side].readings[h], `${row.room.name} rises`);
    }
  }
});

test('the default smoke day agrees with the verdict numbers for the funded rooms', () => {
  const plan = defaultPlan();
  const day = SmokeDay.computeSmokeDay(plan, 'heavy');
  const impact = plan.summary.fundedImpact;
  assert.equal(day.group.peakBefore.toFixed(1), impact.weightedBaselinePm25.toFixed(1));
  assert.equal(day.group.peakAfter.toFixed(1), impact.weightedFinalPm25.toFixed(1));
  assert.equal(day.group.peakBefore.toFixed(1), '77.1');
  assert.equal(day.group.peakAfter.toFixed(1), '32.4');
});

test('the three scenarios produce the documented default-plan results', () => {
  const plan = defaultPlan();
  const expected = {
    moderate: { peaks: ['28.7', '12.1'], hours: [1652, 1652], good: [0, 370.5], rooms: [64, 64] },
    heavy: { peaks: ['77.1', '32.4'], hours: [0, 425.1875], good: [0, 0], rooms: [0, 18] },
    severe: { peaks: ['116.9', '49.1'], hours: [0, 370.5], good: [0, 0], rooms: [0, 16] },
  };
  for (const [key, want] of Object.entries(expected)) {
    const day = SmokeDay.computeSmokeDay(plan, key);
    assert.deepEqual([day.group.peakBefore.toFixed(1), day.group.peakAfter.toFixed(1)], want.peaks, key);
    close(day.hoursBefore, want.hours[0], 1e-9, key);
    close(day.hoursAfter, want.hours[1], 1e-9, key);
    close(day.goodHoursBefore, want.good[0], 1e-9, key);
    close(day.goodHoursAfter, want.good[1], 1e-9, key);
    assert.deepEqual([day.roomHoursBefore, day.roomHoursAfter], want.rooms, key);
    assert.equal(day.totalStudentHours, 1652, key);
    assert.equal(day.totalRoomHours, 64, key);
  }
});

test('indoor PM2.5 falls at every later hour as clean-air delivery rises', () => {
  for (const room of Core.defaultRooms()) {
    for (const s of SmokeDay.SCENARIOS) {
      let previous = null;
      for (let units = 0; units <= 4; units += 1) {
        const readings = SmokeDay.hourlyReadings(SmokeDay.roomCourse(room, s.outdoorPm25, { merv13: false, hepaUnits: units, boxUnits: 0 }));
        if (previous) readings.forEach((v, h) => assert.ok(v < previous[h], `${room.name} ${s.key} ${units} units hour ${h}`));
        previous = readings;
      }
      const merv = SmokeDay.hourlyReadings(SmokeDay.roomCourse(room, s.outdoorPm25, { merv13: true, hepaUnits: 0, boxUnits: 0 }));
      const none = SmokeDay.hourlyReadings(SmokeDay.roomCourse(room, s.outdoorPm25, NO_ACTION));
      merv.forEach((v, h) => assert.ok(v < none[h], `${room.name} ${s.key} MERV 13 hour ${h}`));
    }
  }
});

test('indoor PM2.5 rises and protected hours never rise as outdoor AQI climbs', () => {
  const plan = defaultPlan();
  const days = SmokeDay.SCENARIOS.map((s) => SmokeDay.computeSmokeDay(plan, s.key));
  for (let i = 1; i < days.length; i += 1) {
    assert.ok(days[i].outdoor.aqi > days[i - 1].outdoor.aqi);
    assert.ok(days[i].hoursAfter <= days[i - 1].hoursAfter);
    assert.ok(days[i].hoursBefore <= days[i - 1].hoursBefore);
    days[i].rooms.forEach((row, r) => {
      for (const side of ['before', 'after']) {
        for (let h = 1; h <= 8; h += 1) assert.ok(row[side].readings[h] > days[i - 1].rooms[r][side].readings[h], `${row.room.name} ${side} ${h}`);
      }
    });
  }
});

test('funding never raises PM2.5 or loses protected hours, and unfunded rooms do not change', () => {
  for (const budget of [0, 500, 1500, 5000]) {
    const plan = Core.planCampus({ ...Core.defaultScenario(), budget });
    for (const s of SmokeDay.SCENARIOS) {
      const day = SmokeDay.computeSmokeDay(plan, s.key);
      assert.ok(day.hoursAfter >= day.hoursBefore);
      for (const row of day.rooms) {
        assert.ok(row.after.peakPm25 <= row.before.peakPm25);
        if (!row.funded) assert.deepEqual(row.after.readings, row.before.readings, row.room.name);
      }
    }
  }
});

test('an hour counts only when the room stays at or below the threshold for the whole hour', () => {
  assert.equal(SmokeDay.hoursAtOrBelow([0, 0, 0, 0, 0, 0, 0, 0, 0], 35.4), 8);
  assert.equal(SmokeDay.hoursAtOrBelow([4, 35.4, 35.5, 40, 40, 40, 40, 40, 40], 35.4), 1);
  assert.equal(SmokeDay.hoursAtOrBelow([4, 35.5, 40, 40, 40, 40, 40, 40, 40], 35.4), 0);
  assert.equal(SmokeDay.hoursAtOrBelow([50, 36, 35, 30, 30, 30, 30, 30, 30], 35.4), 6);
});

test('protected student-hours equal a direct recount over rooms and clock hours', () => {
  const plan = defaultPlan();
  for (const s of SmokeDay.SCENARIOS) {
    const day = SmokeDay.computeSmokeDay(plan, s.key);
    let recount = 0;
    plan.roomEvals.forEach((roomEval, i) => {
      const room = roomEval.room;
      const course = SmokeDay.roomCourse(room, s.outdoorPm25, plan.optimized.selections[i].action);
      for (let h = 0; h < 8; h += 1) {
        if (Math.max(SmokeDay.pm25At(course, h), SmokeDay.pm25At(course, h + 1)) <= 35.4) recount += (room.students * room.occupiedHours) / 8;
      }
    });
    close(day.hoursAfter, recount, 1e-9, s.key);
  }
});

test('the only difference from the steady-state stress table is hours while smoke is building', () => {
  const plan = defaultPlan();
  const steady = StressTest.evaluateTierAtOutdoor(plan, 148.6).reduce((acc, r) => acc + r.fundedAtModerate, 0);
  const day = SmokeDay.computeSmokeDay(plan, 'heavy');
  const building = day.rooms.reduce((acc, r) => (
    r.after.course.steadyPm25 > 35.4 ? acc + (r.studentHours * r.after.hoursAtModerate) / 8 : acc
  ), 0);
  close(day.hoursAfter - building, steady, 1e-9);
});

test('the funded breakdown matches the exact knapsack plan room by room', () => {
  for (const budget of [0, 1500, 5000]) {
    const plan = Core.planCampus({ ...Core.defaultScenario(), budget });
    const day = SmokeDay.computeSmokeDay(plan, 'heavy');
    assert.equal(day.fundedCount, plan.summary.fundedRooms);
    assert.equal(day.rooms.reduce((acc, r) => acc + r.cost, 0), plan.summary.spent);
    day.rooms.forEach((row, i) => {
      assert.equal(row.funded, plan.summary.rows[i].cost > 0);
      assert.deepEqual(row.action, plan.summary.rows[i].action);
    });
  }
});

test('running a smoke day never changes the plan it is given', () => {
  const plan = defaultPlan();
  const before = JSON.stringify(plan);
  for (const s of SmokeDay.SCENARIOS) SmokeDay.computeSmokeDay(plan, s.key);
  assert.equal(JSON.stringify(plan), before);
});

test('zero budget, empty rooms and invalid input produce finite or withheld results', () => {
  const none = SmokeDay.computeSmokeDay({ ...Core.defaultScenario(), budget: 0 }, 'heavy');
  assert.equal(none.groupFunded, false);
  assert.equal(none.fundedCount, 0);
  assert.equal(none.group.rows.length, 8, 'the chart falls back to all rooms');
  assert.equal(none.group.peakReduction, 0);
  assert.equal(none.hoursAfter, none.hoursBefore);

  const empty = Core.defaultScenario();
  for (const room of empty.rooms) room.students = 0;
  const emptyDay = SmokeDay.computeSmokeDay(empty, 'heavy');
  assert.equal(emptyDay.group, null);
  assert.equal(emptyDay.totalStudentHours, 0);
  assert.equal(emptyDay.hoursAfter, 0);

  const invalid = SmokeDay.computeSmokeDay({ ...Core.defaultScenario(), outdoorPm25: 'abc' }, 'heavy');
  assert.deepEqual(invalid, { inputValid: false, rooms: [], group: null });
});

test('occupancy above eight hours is capped to the school day', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms = [{ ...scenario.rooms[0], students: 10, occupiedHours: 12 }];
  assert.equal(SmokeDay.computeSmokeDay(scenario, 'heavy').totalStudentHours, 80);
});

test('every smoke day string exists in both languages with matching placeholders', () => {
  const keys = I18n.keys('en').filter((k) => k.startsWith('smokeDay.') || k.startsWith('memo.smoke'));
  assert.ok(keys.length >= 45);
  const vars = (text) => [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
  const dash = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);
  for (const key of keys) {
    assert.ok(I18n.STRINGS.es[key], key);
    assert.deepEqual(vars(I18n.STRINGS.es[key]), vars(I18n.STRINGS.en[key]), key);
    for (const lang of ['en', 'es']) assert.ok(!dash.test(I18n.STRINGS[lang][key]), `${lang} ${key}`);
  }
  const app = readFileSync(join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
  for (const m of `${app}${html}`.matchAll(/smokeDay\.[a-z][A-Za-z]+(?=['"])/g)) {
    assert.ok(Object.prototype.hasOwnProperty.call(I18n.STRINGS.en, m[0]), `${m[0]} is defined`);
  }
});

test('the default memo is unchanged and the smoke day paragraph is added only on request', () => {
  const plan = defaultPlan();
  const day = SmokeDay.computeSmokeDay(plan, 'heavy');
  for (const lang of ['en', 'es']) {
    const t = tFor(lang);
    const plain = MemoBuilder.buildMemoLines(plan, lang, t, formatAction);
    assert.ok(!plain.includes(t('memo.smokeHeading')), lang);
    assert.deepEqual(MemoBuilder.buildMemoLines(plan, lang, t, formatAction, null), plain, lang);
    const full = MemoBuilder.buildMemoLines(plan, lang, t, formatAction, day);
    const at = full.indexOf(t('memo.smokeHeading'));
    assert.ok(at > 0 && at < full.indexOf(t('memo.boundariesHeading')), lang);
    const added = full.slice(at, at + 4);
    assert.deepEqual([...full.slice(0, at), ...full.slice(at + 4)], plain, `${lang} only inserts lines`);
    assert.ok(added[1].includes('77.1') && added[1].includes('32.4') && added[1].includes('224'), lang);
    assert.ok(added[1].includes(t('category.very_unhealthy')), lang);
    assert.ok(added[2].includes('425') && added[2].includes('1,652'), lang);
    assert.ok(!added.join(' ').includes('{'), `${lang} resolves every placeholder`);
  }
});

test('the smoke day memo paragraph stays truthful when nothing is funded', () => {
  const plan = Core.planCampus({ ...Core.defaultScenario(), budget: 0 });
  const day = SmokeDay.computeSmokeDay(plan, 'heavy');
  const memo = MemoBuilder.buildMemoText(plan, 'en', tFor('en'), formatAction, day);
  const block = memo.slice(memo.indexOf(I18n.t('en', 'memo.smokeHeading')));
  assert.ok(block.includes(I18n.t('en', 'memo.noPurchases')));
  assert.ok(!block.includes('peaks at'));
});

test('smoke day module loads before app.js and its card sits after the main results', () => {
  const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('<script src="js/smoke-day.js" defer></script>'));
  assert.ok(html.indexOf('src="js/core.js"') < html.indexOf('src="js/smoke-day.js"'));
  assert.ok(html.indexOf('src="js/smoke-day.js"') < html.indexOf('src="js/app.js"'));
  const card = html.indexOf('id="smoke-day-heading"');
  assert.ok(card > html.indexOf('id="target-heading"'), 'after the filmed result cards');
  assert.ok(card < html.indexOf('id="methods-heading"'), 'before the methods');
  assert.ok(html.indexOf('id="sheet"') > card, 'outside the print sheet');
  assert.ok(!html.slice(html.indexOf('id="sheet"')).includes('smoke-day'));
  /* Hidden until this version of app.js runs, so older cached scripts never show it. */
  assert.ok(/<section class="card smoke-day-card" id="smoke-day-card"[^>]* hidden>/.test(html));
  const app = readFileSync(join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.indexOf("$('smoke-day-card').hidden = false") > 0);
  assert.ok(app.indexOf("$('smoke-day-card').hidden = false") < app.indexOf('drawSmokeDayChart(data);'));
});

test('smoke day chart lines and text clear contrast minimums on every band in both themes', () => {
  const css = readFileSync(join(__dirname, '..', 'styles.css'), 'utf8');
  const tokensIn = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
  const darkAt = css.indexOf('@media (prefers-color-scheme: dark)');
  const light = tokensIn(css.slice(0, darkAt));
  const dark = tokensIn(css.slice(darkAt, css.indexOf('*, *::before')));
  const lum = (hex) => {
    const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  for (const [theme, tokens] of [['light', light], ['dark', dark]]) {
    for (const band of ['good-bg', 'moderate-bg', 'usg-bg', 'unhealthy-bg', 'very-bg']) {
      assert.ok(ratio(tokens.ink, tokens[band]) >= 4.5, `${theme} ink on ${band}`);
      assert.ok(ratio(tokens.accent, tokens[band]) >= 3, `${theme} accent on ${band}`);
    }
    for (const band of ['moderate-bg', 'usg-bg']) assert.ok(ratio(tokens['usg-edge'], tokens[band]) >= 3, `${theme} 35.4 line on ${band}`);
  }
  /* Indoor air cannot reach the Hazardous band in any offered scenario. */
  assert.ok(SmokeDay.scenarioByKey('severe').outdoorPm25 * Core.PENETRATION_FACTOR * 1.12 < 225.5);
});
