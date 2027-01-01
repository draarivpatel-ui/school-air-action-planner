'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');

function close(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} not within ${epsilon} of ${expected}`);
}

test('EPA 2024 PM2.5 category edges map to the published AQI endpoints', () => {
  const cases = [
    [0, 0, 'good'], [9.0, 50, 'good'],
    [9.1, 51, 'moderate'], [35.4, 100, 'moderate'],
    [35.5, 101, 'usg'], [55.4, 150, 'usg'],
    [55.5, 151, 'unhealthy'], [125.4, 200, 'unhealthy'],
    [125.5, 201, 'very_unhealthy'], [225.4, 300, 'very_unhealthy'],
    [225.5, 301, 'hazardous'], [325.4, 500, 'hazardous'],
  ];
  for (const [pm, aqi, key] of cases) {
    const got = Core.pm25ToAqi(pm);
    assert.equal(got.inputValid, true, `${pm} valid`);
    assert.equal(got.aqi, aqi, `${pm} aqi`);
    assert.equal(got.key, key, `${pm} key`);
    assert.equal(got.beyondIndex, false);
  }
});

test('PM2.5 is truncated to one tenth before AQI lookup', () => {
  assert.equal(Core.pm25ToAqi(9.09).key, 'good');
  assert.equal(Core.pm25ToAqi(9.19).key, 'moderate');
  assert.equal(Core.pm25ToAqi(35.49).key, 'moderate');
  assert.equal(Core.pm25ToAqi(325.49).key, 'hazardous');
});

test('values above the hazardous breakpoint report 500 plus without inventing a larger index', () => {
  const got = Core.pm25ToAqi(325.5);
  assert.equal(got.inputValid, true);
  assert.equal(got.aqi, 500);
  assert.equal(got.key, 'beyond');
  assert.equal(got.beyondIndex, true);
  assert.equal(Core.pm25ToAqi(500).beyondIndex, true);
});

test('PM2.5 interpolation matches a hand-derived Moderate value', () => {
  const got = Core.pm25ToAqi(20.2);
  const expected = Math.round(((20.2 - 9.1) / (35.4 - 9.1)) * 49 + 51);
  assert.equal(got.aqi, expected);
  assert.equal(got.key, 'moderate');
});

test('PM2.5 input validation rejects hostile, negative, infinite and out-of-range values', () => {
  for (const value of [-0.1, -4, 500.1, NaN, Infinity, -Infinity, '', ' ', 'abc', '0x2a', '0b101', '1e2', '-0', null, undefined, true, {}, []]) {
    assert.equal(Core.sanitizePm25(value).valid, false, String(value));
  }
});

test('PM2.5 input validation accepts zero, decimal input and tiny plain decimals', () => {
  for (const value of [0, '0', 0.1, '0.1', '.5', 500, '500', '0.0000001']) {
    assert.equal(Core.sanitizePm25(value).valid, true, String(value));
  }
  assert.equal(Core.sanitizePm25('0.0000001').value, 0.0000001);
});

test('decimalString keeps tiny shared-link values in plain decimal notation', () => {
  assert.equal(Core.decimalString(0.0000001), '0.0000001');
  assert.ok(!/[eE]/.test(Core.decimalString(0.0000001)));
  assert.equal(Core.decimalString(148.6), '148.6');
});

test('standard classroom baseline matches the hand-derived mass balance', () => {
  const scenario = Core.defaultScenario();
  const room = scenario.rooms[0];
  const baseline = Core.evaluateRoom(room, 148.6, { merv13: false, hepaUnits: 0, boxUnits: 0 });
  const source = 0.8 * 0.6 * 148.6;
  const hvac = 1.1 * 0.20;
  const expected = source / (0.6 + 0.2 + hvac);
  close(baseline.indoorPm25, expected, 1e-10);
  close(baseline.hvacAch, hvac, 1e-12);
  close(baseline.volumeFt3, 9000, 1e-12);
});

test('MERV 13 upgrade changes only the modeled mechanical clean-air rate', () => {
  const scenario = Core.defaultScenario();
  const room = scenario.rooms[0];
  const before = Core.evaluateRoom(room, 148.6, { merv13: false, hepaUnits: 0, boxUnits: 0 });
  const after = Core.evaluateRoom(room, 148.6, { merv13: true, hepaUnits: 0, boxUnits: 0 });
  close(before.hvacAch, 1.1 * 0.20, 1e-12);
  close(after.hvacAch, 1.1 * 0.85, 1e-12);
  assert.ok(after.indoorPm25 < before.indoorPm25);
  assert.equal(after.portableAch, 0);
});

test('every filtration efficiency factor is a physically valid fraction at or below 1.0', () => {
  for (const [key, spec] of Object.entries(Core.FILTRATION)) {
    assert.ok(spec.factor >= 0 && spec.factor <= 1, `${key} factor ${spec.factor} must be in [0, 1]`);
    if (spec.upgradeFactor !== undefined) {
      assert.ok(spec.upgradeFactor > 0 && spec.upgradeFactor <= 1, `${key} upgradeFactor ${spec.upgradeFactor} must be in (0, 1]`);
    }
  }
  assert.equal(Core.FILTRATION.merv8.factor, 0.20);
  assert.equal(Core.FILTRATION.merv8.upgradeFactor, 0.85);
  assert.equal(Core.FILTRATION.merv13.factor, 0.85);
  assert.equal(Core.FILTRATION.none.factor, 0);
});

test('mechanical clean air never exceeds the room system air changes per hour', () => {
  const scenario = Core.defaultScenario();
  for (const room of scenario.rooms) {
    for (const upgraded of [false, true]) {
      const ach = Core.mechanicalAch(room, upgraded);
      const systemAch = Core.ROOM_TYPES[room.type].systemAch;
      assert.ok(ach <= systemAch + 1e-12, `${room.name} upgraded=${upgraded}: ${ach} <= ${systemAch}`);
    }
  }
});

test('commercial HEPA clean-air changes follow CADR times minutes divided by volume', () => {
  const scenario = Core.defaultScenario();
  const room = scenario.rooms[0];
  const got = Core.evaluateRoom(room, 148.6, { merv13: false, hepaUnits: 2, boxUnits: 0 });
  close(got.portableAch, (2 * 450 * 60) / 9000, 1e-12);
});

test('a room marked with no mechanical filtration cannot receive a MERV-only upgrade option', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms = [{ ...scenario.rooms[0], filtration: 'none' }];
  const sc = Core.sanitizeScenario(scenario);
  const evals = Core.enumerateRoomOptions(sc.rooms[0], sc);
  assert.equal(evals.options.some((opt) => opt.action.merv13), false);
});

test('box-fan filter packages appear only when the user explicitly allows them', () => {
  const scenario = Core.defaultScenario();
  const off = Core.sanitizeScenario(scenario);
  const offOptions = Core.enumerateRoomOptions(off.rooms[0], off).options;
  assert.equal(offOptions.some((opt) => opt.action.boxUnits > 0), false);
  scenario.allowBoxKits = true;
  const on = Core.sanitizeScenario(scenario);
  const onOptions = Core.enumerateRoomOptions(on.rooms[0], on).options;
  assert.equal(onOptions.some((opt) => opt.action.boxUnits === 2), true);
});

function bruteForce(roomEvals, budget, costCase) {
  let best = { value: -1, spend: Infinity };
  function walk(index, spend, value) {
    if (spend > budget) return;
    if (index === roomEvals.length) {
      if (value > best.value || (value === best.value && spend < best.spend)) best = { value, spend };
      return;
    }
    for (const opt of roomEvals[index].options) {
      walk(index + 1, spend + opt.costs.firstYear[costCase], value + opt.valueScaled);
    }
  }
  walk(0, 0, 0);
  return best;
}

test('exact optimizer matches brute force on a three-room hand-checkable case', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 900;
  scenario.rooms = scenario.rooms.slice(0, 3);
  const sc = Core.sanitizeScenario(scenario);
  const evals = sc.rooms.map((room) => Core.enumerateRoomOptions(room, sc));
  const optimized = Core.exactOptimize(evals, sc.budget, sc.costCase);
  const brute = bruteForce(evals, sc.budget, sc.costCase);
  assert.equal(optimized.bestValueScaled, brute.value);
  const spend = optimized.selections.reduce((acc, opt) => acc + opt.costs.firstYear.mid, 0);
  assert.equal(spend, brute.spend);
});

function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test('optimizer stays within budget and matches brute force across a deterministic fuzz set', () => {
  const random = lcg(20261220);
  for (let round = 0; round < 24; round += 1) {
    const scenario = Core.defaultScenario();
    scenario.outdoorPm25 = 20 + random() * 160;
    scenario.budget = 300 + Math.floor(random() * 1600);
    scenario.costCase = ['low', 'mid', 'high'][Math.floor(random() * 3)];
    scenario.allowBoxKits = random() > 0.5;
    scenario.rooms = scenario.rooms.slice(0, 3).map((room) => ({
      ...room,
      areaSqFt: 250 + Math.floor(random() * 1800),
      ceilingFt: 8 + Math.floor(random() * 8),
      students: 5 + Math.floor(random() * 100),
      occupiedHours: 1 + Math.floor(random() * 8),
    }));
    const sc = Core.sanitizeScenario(scenario);
    const evals = sc.rooms.map((room) => Core.enumerateRoomOptions(room, sc));
    const optimized = Core.exactOptimize(evals, sc.budget, sc.costCase);
    const brute = bruteForce(evals, sc.budget, sc.costCase);
    const spend = optimized.selections.reduce((acc, opt) => acc + opt.costs.firstYear[sc.costCase], 0);
    assert.equal(optimized.bestValueScaled, brute.value, `round ${round} value`);
    assert.equal(spend, brute.spend, `round ${round} spend`);
    assert.ok(spend <= sc.budget, `round ${round} budget`);
  }
});

test('optimizer remains exact when capacity is capped at the sum of room maximum costs', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = Core.MAX_BUDGET;
  scenario.rooms = scenario.rooms.slice(0, 3);
  const sc = Core.sanitizeScenario(scenario);
  const evals = sc.rooms.map((room) => Core.enumerateRoomOptions(room, sc));
  const optimized = Core.exactOptimize(evals, sc.budget, sc.costCase);
  const brute = bruteForce(evals, sc.budget, sc.costCase);
  const spend = optimized.selections.reduce((acc, opt) => acc + opt.costs.firstYear[sc.costCase], 0);
  const maximumUsefulSpend = evals.reduce((acc, roomEval) => acc + Math.max(...roomEval.options.map((opt) => opt.costs.firstYear[sc.costCase])), 0);
  assert.ok(maximumUsefulSpend < sc.budget);
  assert.equal(optimized.bestValueScaled, brute.value);
  assert.equal(spend, brute.spend);
});

test('zero budget funds no action and produces zero objective value', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 0;
  const plan = Core.planCampus(scenario);
  assert.equal(plan.inputValid, true);
  assert.equal(plan.summary.spent, 0);
  assert.equal(plan.summary.thresholdBenefit, 0);
  assert.equal(plan.summary.rows.every((row) => row.cost === 0), true);
});

test('clear outdoor air funds no false intervention because every marginal benefit is zero', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 4;
  scenario.budget = 5000;
  const plan = Core.planCampus(scenario);
  assert.equal(plan.summary.spent, 0);
  assert.equal(plan.summary.thresholdBenefit, 0);
});

test('the demonstration wildfire scenario reproduces the expected institutional portfolio', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  assert.equal(plan.inputValid, true);
  assert.equal(plan.outdoor.aqi, 224);
  assert.equal(plan.outdoor.key, 'very_unhealthy');
  assert.equal(plan.summary.spent <= plan.scenario.budget, true);
  assert.equal(plan.summary.fundedRooms, 4);
  assert.equal(plan.summary.interventionTotals.hepaUnits, 2);
  assert.equal(plan.summary.interventionTotals.mervRooms, 2);
  assert.ok(plan.summary.thresholdBenefit > 35000);
  assert.ok(plan.summary.firstStepComparisons.length >= 2);
});

test('moderate smoke produces a mixed MERV and portable allocation at the same small grant size', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 38.2;
  const plan = Core.planCampus(scenario);
  assert.equal(plan.summary.interventionTotals.mervRooms > 0, true);
  assert.equal(plan.summary.interventionTotals.hepaUnits > 0, true);
  assert.equal(plan.summary.spent <= 1500, true);
});

test('larger district budget increases target coverage without exceeding the budget', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 38.2;
  scenario.budget = 6000;
  const plan = Core.planCampus(scenario);
  assert.equal(plan.summary.roomsAtTarget, 8);
  assert.equal(plan.summary.finalCoveragePct, 100);
  assert.equal(plan.summary.spent <= 6000, true);
});



test('funded-room weighted impact gives a concrete before and after in plain language', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const impact = plan.summary.fundedImpact;
  assert.ok(impact);
  assert.ok(Math.abs(impact.weightedBaselinePm25 - 77.0881) < 0.001);
  assert.ok(Math.abs(impact.weightedFinalPm25 - 32.3675) < 0.001);
  assert.ok(Math.abs(impact.reductionPct - 58.0123) < 0.001);
  assert.ok(Math.abs(impact.studentHours - 808) < 0.001);
});

test('blank room numeric input falls back to the room-type planning default rather than zero', () => {
  const room = Core.sanitizeRoom({ name: 'Blank probe', type: 'classroom', areaSqFt: '', ceilingFt: '', students: '', occupiedHours: '', filtration: 'merv8' }, 0);
  assert.equal(room.areaSqFt, Core.ROOM_TYPES.classroom.areaSqFt);
  assert.equal(room.ceilingFt, Core.ROOM_TYPES.classroom.ceilingFt);
  assert.equal(room.students, Core.ROOM_TYPES.classroom.students);
  assert.equal(room.occupiedHours, Core.ROOM_TYPES.classroom.occupiedHours);
});

test('next portable-unit candidates price one added unit while retaining the new total count', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 148.6;
  scenario.budget = 3000;
  const plan = Core.planCampus(scenario);
  const item = plan.summary.nextCandidates.find((x) => x.label === 'hepa' && x.roomName === 'Cafeteria' && x.action.hepaUnits === 2);
  assert.ok(item);
  assert.equal(item.cost, Core.PORTABLE_TYPES.hepa.firstYear.mid);
});


test('optimization is deterministic for repeated identical input', () => {
  const scenario = Core.defaultScenario();
  const one = Core.planCampus(scenario);
  const two = Core.planCampus(JSON.parse(JSON.stringify(scenario)));
  assert.deepEqual(one.optimized.selections.map((opt) => opt.key), two.optimized.selections.map((opt) => opt.key));
  assert.equal(one.summary.spent, two.summary.spent);
  assert.equal(one.summary.thresholdBenefit, two.summary.thresholdBenefit);
});

test('invalid PM2.5 withholds the allocation rather than returning a false plan', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = '0x2a';
  const plan = Core.planCampus(scenario);
  assert.equal(plan.inputValid, false);
  assert.equal(plan.summary, null);
});

test('hostile room names and control characters are bounded without changing the objective math', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms[0].name = '=HYPERLINK("x")\n\u0000'.repeat(20);
  const sc = Core.sanitizeScenario(scenario);
  assert.ok(sc.rooms[0].name.length <= 70);
  assert.equal(Core.planCampus(sc).inputValid, true);
});

test('room-name sanitization strips invisible and bidirectional control characters', () => {
  const room = Core.sanitizeRoom({ name: 'Gym\u202e reversed \u200b\u061c\u00ad\u0085\u2028\u2029\u2060\ufeff wing', type: 'classroom' }, 0);
  assert.ok(room.name.startsWith('Gym reversed'));
  assert.ok(room.name.endsWith('wing'));
  assert.ok(!/[\u0085\u00ad\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/.test(room.name));
});

test('target display precision expands values that would round to 9.0', () => {
  assert.equal(Core.targetPm25Digits(9.0056), 2);
  assert.equal(Core.targetPm25Digits(8.996), 2);
  assert.equal(Core.targetPm25Digits(9.06), 1);
  assert.equal(Core.targetPm25Digits(19.5), 1);
});

test('target display rounds a just-missed value up enough to avoid a false 9.00', () => {
  assert.equal(Core.targetDisplayPm25(9.004184100418412, false), 9.01);
  assert.equal(Core.targetDisplayPm25(9.0056, false), 9.01);
  assert.equal(Core.targetDisplayPm25(9.064, false), 9.064);
  assert.equal(Core.targetDisplayPm25(8.996, true), 8.996);
});

test('higher objective precision selects the target-reaching option in the small-room rounding case', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 36.6;
  scenario.budget = Core.MAX_BUDGET;
  scenario.rooms = [{ name: 'Gym rounding probe', type: 'gym', areaSqFt: 6000, ceilingFt: 22, students: 1, occupiedHours: 1, filtration: 'merv8' }];
  const plan = Core.planCampus(scenario);
  assert.equal(plan.summary.rows[0].targetMet, true);
  assert.equal(plan.summary.rows[0].finalPm25 <= Core.PM25_TARGET, true);
  assert.equal(plan.summary.spent, plan.summary.costToTarget);
});

test('zero-student rooms do not inflate or block the student-hour target cost', () => {
  const base = Core.defaultScenario();
  base.outdoorPm25 = 38.2;
  base.budget = Core.MAX_BUDGET;
  base.rooms = base.rooms.slice(0, 1);
  const basePlan = Core.planCampus(base);
  const withZero = JSON.parse(JSON.stringify(base));
  withZero.rooms.push({ name: 'Empty oversized gym', type: 'gym', areaSqFt: 20000, ceilingFt: 40, students: 0, occupiedHours: 0, filtration: 'merv8' });
  const zeroPlan = Core.planCampus(withZero);
  assert.equal(basePlan.summary.costToTarget > 0, true);
  assert.equal(zeroPlan.summary.costToTarget, basePlan.summary.costToTarget);
  assert.deepEqual(zeroPlan.summary.impossibleRooms, []);
  const zeroOnly = Core.planCampus({ ...withZero, rooms: withZero.rooms.slice(1) });
  assert.equal(zeroOnly.summary.costToTarget, 0);
  assert.equal(zeroOnly.summary.totalStudentHours, 0);
});

test('scenario hash round-trips the full multi-room inventory', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms[0].name = 'Science wing = odd name, with comma';
  scenario.allowBoxKits = true;
  const encoded = Core.encodeScenarioHash(scenario, 'es');
  const decoded = Core.decodeScenarioHash(`#${encoded}`);
  assert.equal(decoded.lang, 'es');
  assert.equal(decoded.hasState, true);
  assert.deepEqual(decoded.scenario, Core.sanitizeScenario(scenario));
});

test('hostile or oversized scenario hashes fall back safely', () => {
  assert.equal(Core.decodeScenarioHash('#scenario=%7B%22bad%22%3A').scenario, null);
  const long = `#scenario=${'1'.repeat(11000)}`;
  assert.equal(Core.decodeScenarioHash(long).scenario, null);
});

test('cost cases change optimization spending while preserving low middle high ordering', () => {
  const scenario = Core.defaultScenario();
  for (const costCase of ['low', 'mid', 'high']) {
    scenario.costCase = costCase;
    const plan = Core.planCampus(scenario);
    assert.ok(plan.summary.spentByCase.low <= plan.summary.spentByCase.mid);
    assert.ok(plan.summary.spentByCase.mid <= plan.summary.spentByCase.high);
  }
});

test('roiPer1000 is zero for zero cost and scaled for funded actions', () => {
  assert.equal(Core.roiPer1000(0, 0), 0);
  assert.equal(Core.roiPer1000(5000000, 250), 20);
});

test('five-year lifecycle cost combines upfront and four years of filter replacements per cfm', () => {
  const hepa = Core.lifecycleCost5Year('hepa', 'mid');
  assert.equal(hepa.cadrCfm, 450);
  assert.equal(hepa.firstYear, 440);
  assert.equal(hepa.annual, 90);
  assert.equal(hepa.fiveYear, 440 + 90 * 4);
  close(hepa.perCfm, (440 + 90 * 4) / 450, 1e-12);
  const box = Core.lifecycleCost5Year('box', 'mid');
  assert.equal(box.cadrCfm, 260);
  assert.equal(box.firstYear, 160);
  assert.equal(box.annual, 70);
  assert.equal(box.fiveYear, 160 + 70 * 4);
  close(box.perCfm, (160 + 70 * 4) / 260, 1e-12);
  // Box kits cost less per cfm than commercial HEPA in the middle case.
  assert.ok(box.perCfm < hepa.perCfm);
  // Every cost case produces a positive per-cfm figure.
  for (const costCase of ['low', 'mid', 'high']) {
    for (const type of ['hepa', 'box']) {
      const lc = Core.lifecycleCost5Year(type, costCase);
      assert.ok(lc.fiveYear > 0 && lc.perCfm > 0, `${type} ${costCase}`);
    }
  }
  assert.equal(Core.lifecycleCost5Year('unknown', 'mid'), null);
});

test('room and scenario sanitizers clamp absurd values to documented planning bounds', () => {
  const sc = Core.sanitizeScenario({
    outdoorPm25: 150,
    budget: 99999999,
    costCase: 'wild',
    rooms: [{ name: 'x', type: 'unknown', areaSqFt: 1, ceilingFt: 99, students: 9999, occupiedHours: 99, filtration: 'bad' }],
  });
  assert.equal(sc.budget, Core.MAX_BUDGET);
  assert.equal(sc.costCase, 'mid');
  assert.equal(sc.rooms[0].type, 'classroom');
  assert.equal(sc.rooms[0].areaSqFt, 100);
  assert.equal(sc.rooms[0].ceilingFt, 40);
  assert.equal(sc.rooms[0].students, 500);
  assert.equal(sc.rooms[0].occupiedHours, 12);
  assert.equal(sc.rooms[0].filtration, 'merv8');
});

test('browser persistence serializer is exported and preserves the full scenario shape', () => {
  assert.equal(typeof Core.serializeScenario, 'function');
  const scenario = Core.defaultScenario();
  scenario.rooms[0].name = 'Serialization probe';
  scenario.rooms[0].filtration = 'none';
  const serialized = Core.serializeScenario(scenario);
  assert.equal(serialized.rooms.length, 8);
  assert.equal(serialized.rooms[0].name, 'Serialization probe');
  assert.equal(serialized.rooms[0].filtration, 'none');
  assert.deepEqual(Object.keys(serialized).sort(), ['allowBoxKits', 'budget', 'costCase', 'outdoorPm25', 'rooms']);
});

test('the summary reports the unspent remainder and never a negative one', () => {
  const run = (budget) => {
    const scenario = Core.defaultScenario();
    scenario.budget = budget;
    return Core.planCampus(scenario);
  };
  const demo = run(1500);
  assert.equal(demo.summary.spent, 1498);
  assert.equal(demo.summary.remaining, 2);
  assert.equal(run(1498).summary.remaining, 0, 'a budget the plan spends exactly leaves nothing');
  assert.equal(run(0).summary.remaining, 0);
  const large = run(100000);
  assert.equal(large.summary.remaining, 100000 - large.summary.spent);
  for (let budget = 0; budget <= 5000; budget += 137) {
    const plan = run(budget);
    assert.ok(plan.summary.spent <= budget, `spent ${plan.summary.spent} within budget ${budget}`);
    assert.equal(plan.summary.remaining, budget - plan.summary.spent);
  }
});

test('the room inventory limit is twelve and larger plans and shared inventories are rejected', () => {
  assert.equal(Core.MAX_ROOMS, 12);
  const scenario = Core.defaultScenario();
  while (scenario.rooms.length < 20) scenario.rooms.push({ ...scenario.rooms[0], name: `Extra ${scenario.rooms.length + 1}` });
  const plan = Core.planCampus(scenario);
  assert.equal(plan.scenario.rooms.length, 12);
  assert.equal(plan.inputValid, false);
  assert.equal(plan.summary, null);
  const link = Core.decodeScenarioHash(new URLSearchParams({ scenario: JSON.stringify(scenario) }).toString());
  assert.equal(link.tooManyRooms, true);
  assert.equal(link.scenario, null);
});

test('MERV filtration factors stay at documented planning values with accurate ASHRAE 52.2 disclosure', () => {
  // The numbers are illustrative planning assumptions, not ASHRAE 52.2 ratings.
  assert.equal(Core.FILTRATION.merv8.factor, 0.20);
  assert.equal(Core.FILTRATION.merv8.upgradeFactor, 0.85);
  assert.equal(Core.FILTRATION.merv13.factor, 0.85);
  assert.equal(Core.FILTRATION.none.factor, 0);
  // The source comment must disclose that ASHRAE 52.2 sets no E1 minimum for MERV 8
  // and state the accurate ASHRAE 52.2-2017 MERV 13 minimums: E1 (0.3-1 um) at least
  // 50 percent, E2 at least 85 percent
  // and E3 at least 90 percent. The erroneous "50 to 65 percent" claim must not return.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'core.js'), 'utf8');
  const commentStart = src.indexOf('Single-pass PM2.5');
  const commentEnd = src.indexOf('const FILTRATION');
  assert.ok(commentStart > 0 && commentEnd > commentStart, 'FILTRATION comment block exists');
  const comment = src.slice(commentStart, commentEnd).replace(/\s+/g, ' ');
  assert.ok(comment.includes('no E1'), 'discloses no E1 minimum for MERV 8');
  assert.ok(comment.includes('E2'), 'mentions E2 range');
  assert.ok(comment.includes('52.2-2017'), 'cites the 2017 revision that introduced the E1 floor');
  assert.ok(comment.includes('at least 50 percent'), 'states the MERV 13 E1 floor of at least 50 percent');
  assert.ok(comment.includes('at least 85 percent'), 'states the MERV 13 E2 floor of at least 85 percent');
  assert.ok(comment.includes('at least 90 percent'), 'states the MERV 13 E3 floor of at least 90 percent');
  assert.ok(!/50\s+to\s+65/.test(comment), 'must not reintroduce the erroneous 50 to 65 percent claim');
  assert.ok(comment.includes('illustrative') || comment.includes('planning assumption'), 'labels factors as planning assumptions');
  assert.ok(!comment.includes('aligned with ASHRAE'), 'must not claim ASHRAE alignment');
});

test('mechanicalAch models filtered recirculation only and returns zero for no filtration', () => {
  const scenario = Core.defaultScenario();
  const classroom = scenario.rooms[0];
  // Filtered recirculation = systemAch * filter factor, never above the system rate.
  assert.ok(Math.abs(Core.mechanicalAch(classroom, false) - 1.1 * 0.20) < 1e-12);
  assert.ok(Math.abs(Core.mechanicalAch(classroom, true) - 1.1 * 0.85) < 1e-12);
  // A room with no mechanical filtration gets zero recirculation credit, matching its label.
  const noFilt = { ...classroom, filtration: 'none' };
  assert.equal(Core.mechanicalAch(noFilt, false), 0);
  assert.equal(Core.mechanicalAch(noFilt, true), 0);
  // The source comment must state this models recirculation, not outdoor-air intake.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'core.js'), 'utf8');
  const fnStart = src.indexOf('Filtered recirculation clean-air changes');
  assert.ok(fnStart > 0, 'mechanicalAch comment exists');
  const fnComment = src.slice(fnStart, src.indexOf('function mechanicalAch'));
  assert.ok(fnComment.includes('recirculation'), 'states recirculation model');
  assert.ok(fnComment.includes('outdoor'), 'clarifies outdoor air is separate');
});

test('rawBudgetValid accepts whole-dollar integers and rejects garbage', () => {
  assert.equal(Core.rawBudgetValid(undefined), true, 'absent is valid (falls back to default)');
  assert.equal(Core.rawBudgetValid(null), true, 'null is valid (falls back to default)');
  assert.equal(Core.rawBudgetValid(1500), true);
  assert.equal(Core.rawBudgetValid('1500'), true);
  assert.equal(Core.rawBudgetValid('0'), true);
  assert.equal(Core.rawBudgetValid('100000'), true);
  assert.equal(Core.rawBudgetValid('abc'), false);
  assert.equal(Core.rawBudgetValid('12.5'), false);
  assert.equal(Core.rawBudgetValid('-5'), false);
  assert.equal(Core.rawBudgetValid('100001'), false);
  assert.equal(Core.rawBudgetValid(''), false);
  assert.equal(Core.rawBudgetValid(' 1500 '), true, 'trims whitespace');
  assert.equal(Core.rawBudgetValid(true), false);
  assert.equal(Core.rawBudgetValid({}), false);
  assert.equal(Core.rawBudgetValid([]), false);
});

function decodeWithBudget(budget, lang = 'en') {
  const params = new URLSearchParams();
  params.set('v', '2');
  params.set('lang', lang);
  params.set('scenario', JSON.stringify({ ...Core.defaultScenario(), budget }));
  return Core.decodeScenarioHash(`#${params.toString()}`);
}

test('decodeScenarioHash flags a share link whose raw budget was invalid', () => {
  // Valid budget: no warning.
  const good = Core.encodeScenarioHash({ ...Core.defaultScenario(), budget: 5000 }, 'en');
  const goodDecoded = Core.decodeScenarioHash(`#${good}`);
  assert.equal(goodDecoded.budgetWarning, false);
  assert.equal(goodDecoded.scenario.budget, 5000);
  // Absent budget: valid, silent default.
  assert.equal(decodeWithBudget(undefined).budgetWarning, false);
  assert.equal(decodeWithBudget(null).budgetWarning, false);
  assert.equal(decodeWithBudget(null).scenario.budget, 1500);
  // No scenario in the hash: no warning.
  assert.equal(Core.decodeScenarioHash('#lang=en').budgetWarning, false);
  assert.equal(Core.decodeScenarioHash('').budgetWarning, false);
});

test('share-link budget warnings tell the truth about the amount actually shown, in both languages', () => {
  const I18n = require('../js/i18n.js');
  const messageFor = (lang, decoded) => {
    if (!decoded.budgetWarning) return '';
    return decoded.budgetWarning.kind === 'adjusted'
      ? I18n.t(lang, 'error.budgetShareLinkAdjusted', { amount: I18n.fmtMoney(lang, decoded.budgetWarning.value) })
      : I18n.t(lang, 'error.budgetShareLink');
  };
  // Non-numeric garbage: the default $1,500 is actually shown, and the warning says so.
  const garbage = decodeWithBudget('abc');
  assert.equal(garbage.scenario.budget, 1500);
  assert.deepEqual(garbage.budgetWarning, { kind: 'default' });
  // NaN cannot survive JSON, but a "NaN" string is equally unparseable.
  const nanString = decodeWithBudget('NaN');
  assert.equal(nanString.scenario.budget, 1500);
  assert.deepEqual(nanString.budgetWarning, { kind: 'default' });
  for (const lang of ['en', 'es']) {
    assert.ok(messageFor(lang, garbage).includes('1,500'), `${lang} default warning names $1,500`);
    assert.ok(!messageFor(lang, garbage).includes('ajust') && !messageFor(lang, garbage).includes('adjusted'), `${lang} default warning does not claim an adjustment`);
  }
  // Negative numeric budget: clamped to $0, and the warning states $0, not the default.
  const negative = decodeWithBudget(-5);
  assert.equal(negative.scenario.budget, 0);
  assert.deepEqual(negative.budgetWarning, { kind: 'adjusted', value: 0 });
  // Over-max numeric budget: clamped to $100,000, and the warning states that amount.
  const overMax = decodeWithBudget(99999999);
  assert.equal(overMax.scenario.budget, 100000);
  assert.deepEqual(overMax.budgetWarning, { kind: 'adjusted', value: 100000 });
  // Fractional numeric budget: rounded to $2, and the warning states $2.
  const fractional = decodeWithBudget(1.5);
  assert.equal(fractional.scenario.budget, 2);
  assert.deepEqual(fractional.budgetWarning, { kind: 'adjusted', value: 2 });
  // Decimal budget: rounded, and the warning states the rounded amount.
  const decimal = decodeWithBudget(12.5);
  assert.equal(decimal.scenario.budget, 13);
  assert.deepEqual(decimal.budgetWarning, { kind: 'adjusted', value: 13 });
  for (const lang of ['en', 'es']) {
    const negativeMsg = messageFor(lang, negative);
    assert.ok(negativeMsg.includes('$0'), `${lang} adjusted warning names $0`);
    assert.ok(!negativeMsg.includes('1,500'), `${lang} adjusted warning never claims the $1,500 default`);
    const overMsg = messageFor(lang, overMax);
    assert.ok(overMsg.includes('100,000'), `${lang} adjusted warning names $100,000`);
    assert.ok(!overMsg.includes('1,500'), `${lang} over-max warning never claims the default`);
    const fracMsg = messageFor(lang, fractional);
    assert.ok(fracMsg.includes('$2'), `${lang} adjusted warning names $2`);
    assert.ok(!fracMsg.includes('1,500'), `${lang} fractional warning never claims the default`);
  }
  // The adjusted message template localizes in both languages.
  assert.equal(I18n.t('en', 'error.budgetShareLinkAdjusted', { amount: '$0' }), 'The share link budget was adjusted to $0. Enter the intended budget.');
  assert.equal(I18n.t('es', 'error.budgetShareLinkAdjusted', { amount: '$0' }), 'El presupuesto del enlace compartido se ajustó a $0. Ingrese el presupuesto previsto.');
});

test('unnamed rooms take the injected localized default name in both languages', () => {
  const I18n = require('../js/i18n.js');
  assert.equal(I18n.t('en', 'room.defaultName', { index: 9 }), 'Room 9');
  assert.equal(I18n.t('es', 'room.defaultName', { index: 9 }), 'Salón 9');
  // The sanitizer uses the injected fallback for blank or missing names.
  assert.equal(Core.sanitizeRoom({ type: 'classroom' }, 8, I18n.t('es', 'room.defaultName', { index: 9 })).name, 'Salón 9');
  assert.equal(Core.sanitizeRoom({ name: '  ', type: 'classroom' }, 8, I18n.t('es', 'room.defaultName', { index: 9 })).name, 'Salón 9');
  assert.equal(Core.sanitizeRoom({ type: 'classroom' }, 8, I18n.t('en', 'room.defaultName', { index: 9 })).name, 'Room 9');
  // Without an injection the core default stays the neutral English label.
  assert.equal(Core.sanitizeRoom({ type: 'classroom' }, 8).name, 'Room 9');
  // A Spanish share link decoded with the app fallback produces Spanish room names,
  // while names the link actually carries are preserved untouched.
  const params = new URLSearchParams();
  params.set('lang', 'es');
  params.set('scenario', JSON.stringify({ rooms: [{ type: 'classroom' }, { name: 'Biblioteca', type: 'library' }] }));
  const fallback = (index, linkLang) => I18n.t(linkLang || 'en', 'room.defaultName', { index: index + 1 });
  const decoded = Core.decodeScenarioHash(`#${params.toString()}`, fallback);
  assert.equal(decoded.lang, 'es');
  assert.equal(decoded.scenario.rooms[0].name, 'Salón 1');
  assert.equal(decoded.scenario.rooms[1].name, 'Biblioteca');
  // An English link through the same fallback stays English.
  const enParams = new URLSearchParams();
  enParams.set('lang', 'en');
  enParams.set('scenario', JSON.stringify({ rooms: [{ type: 'classroom' }] }));
  const enDecoded = Core.decodeScenarioHash(`#${enParams.toString()}`, fallback);
  assert.equal(enDecoded.scenario.rooms[0].name, 'Room 1');
});

test('share links reject non-scenarios and structured PM inputs without replacing a valid plan', () => {
  for (const value of [null, 42, true, 'text', [], {}, { unrelated: 1 }, { rooms: 'none' },
    { outdoorPm25: { toString: 1 } }, { rooms: [null] }, { rooms: [] }]) {
    const hash = new URLSearchParams({ scenario: JSON.stringify(value), lang: 'es' });
    const decoded = Core.decodeScenarioHash(String(hash));
    assert.equal(decoded.scenario, null, JSON.stringify(value));
    assert.equal(decoded.lang, null);
  }
});

test('shared room fields use only named presets and never coerce nested objects or arrays', () => {
  const raw = JSON.parse('{"__proto__":{"plannerProbe":1},"rooms":[{"name":{"toString":42},"type":["portable"],"filtration":["none"]},{"type":"constructor","filtration":"__proto__"}]}');
  const hash = new URLSearchParams({ scenario: JSON.stringify(raw), lang: 'es' });
  const decoded = Core.decodeScenarioHash(String(hash), (i) => 'Salón ' + (i + 1));
  assert.deepEqual(decoded.scenario.rooms.map((r) => [r.name, r.type, r.filtration]),
    [['Salón 1', 'classroom', 'merv8'], ['Salón 2', 'classroom', 'merv8']]);
  assert.equal(Object.hasOwn(decoded.scenario, '__proto__'), false);
  assert.equal(Object.prototype.plannerProbe, undefined);
  const named = Core.encodeScenarioHash({ rooms: [{ name: 'Room 9', customName: true }] }, 'es');
  assert.equal(Core.decodeScenarioHash(named).scenario.rooms[0].customName, true);
  assert.equal(Core.planCampus(decoded.scenario).inputValid, true);
});

test('budget and occupancy boundaries keep spending and exposure finite', () => {
  for (const [budget, expected] of [[NaN, 1500], [Infinity, 1500], [-1, 0], [0, 0], [1e12, Core.MAX_BUDGET]]) {
    const rooms = Array.from({ length: Core.MAX_ROOMS }, (_, i) => ({ students: [-1, NaN, Infinity, 501][i % 4] }));
    const { scenario, summary } = Core.planCampus({ budget, rooms });
    assert.equal(scenario.budget, expected);
    assert.equal(scenario.rooms.length, Core.MAX_ROOMS);
    assert.deepEqual(scenario.rooms.slice(0, 4).map((room) => room.students), [0, 24, 24, 500]);
    assert.ok(summary.spent >= 0 && summary.spent <= expected);
    assert.ok(Number.isFinite(summary.exposureReductionPct));
    assert.equal(summary.remaining + summary.spent, expected);
    if (!expected) assert.equal(summary.fundedRooms, 0);
  }
});

test('fine smoke changes the $1,500 list but preserves the $2,500 list', () => {
  for (const [budget, main, smoke] of [
    [1500, [1498, '1m 2h 3h 5m', '77.1', '32.4', '54.8'], [1320, '2h 3h 5h', '78.9', '23.8', '55.2']],
    [2500, [2472, '0m 1h 2h 3h 5h 6h', '77.2', '31.6', '40.7'], [2472, '0m 1h 2h 3h 5h 6h', '77.2', '33.0', '41.8']],
  ]) {
    const scenario = { ...Core.defaultScenario(), budget };
    if (budget === 1500) {
      const original = Core.planCampus(scenario).summary;
      const smokeOptions = Core.planForSmoke(scenario).roomEvals;
      const fixed = original.rows.map((row, i) =>
        smokeOptions[i].options.find((o) => o.key === row.selected.key).exposure.finalExposure);
      const funded = fixed.reduce((sum, value, i) => sum + (original.rows[i].cost ? value : 0), 0);
      assert.equal((funded / original.fundedImpact.studentHours).toFixed(1), '38.5');
      assert.equal((fixed.reduce((a, b) => a + b) / original.totalStudentHours).toFixed(1), '57.8');
    }
    for (const [solve, expected] of [[Core.planCampus, main], [Core.planForSmoke, smoke], [Core.planCampus, main]]) {
      const s = solve(scenario).summary;
      const list = s.rows.flatMap(({ action }, i) => [
        ...(action.merv13 ? [i + 'm'] : []),
        ...Array(action.hepaUnits).fill(i + 'h'),
        ...Array(action.boxUnits).fill(i + 'b'),
      ]).join(' ');
      assert.equal((s.baselineExposure / s.totalStudentHours).toFixed(1), '76.7');
      assert.deepEqual([s.spent, list, s.fundedImpact.weightedBaselinePm25.toFixed(1),
        s.fundedImpact.weightedFinalPm25.toFixed(1), (s.finalExposure / s.totalStudentHours).toFixed(1)], expected);
    }
  }
});

test('fine smoke also changes existing MERV 13 filtration without mutating the inventory', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms[0].filtration = 'merv13';
  const before = structuredClone(scenario);
  const s = Core.planForSmoke(scenario).summary;
  assert.equal(s.rows[0].baseline.hvacAch, Core.ROOM_TYPES.classroom.systemAch * 0.50);
  assert.deepEqual(scenario, before);
});
