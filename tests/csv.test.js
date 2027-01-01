'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../js/core.js');

test('CSV escaping prefixes formula-leading cells before spreadsheet applications can interpret them', () => {
  const cases = [
    ['=2+2', "'=2+2"],
    ['+2+2', "'+2+2"],
    ['-2+2', "'-2+2"],
    ['@cmd', "'@cmd"],
    [' =2+2', "' =2+2"],
    ['\t=cmd', "'\t=cmd"],
    ['\n@x', '"\'\n@x"'],
  ];
  for (const [input, expected] of cases) assert.equal(Core.csvEscapeCell(input), expected, JSON.stringify(input));
});

test('CSV escaping quotes commas, quotes and line breaks while doubling quotes', () => {
  assert.equal(Core.csvEscapeCell('plain'), 'plain');
  assert.equal(Core.csvEscapeCell('a,b'), '"a,b"');
  assert.equal(Core.csvEscapeCell('she said "yes"'), '"she said ""yes"""');
  assert.equal(Core.csvEscapeCell('line one\nline two'), '"line one\nline two"');
  assert.equal(Core.csvEscapeCell('line one\r\nline two'), '"line one\r\nline two"');
});

test('CSV escaping strips null bytes and handles empty values deterministically', () => {
  assert.equal(Core.csvEscapeCell('a\u0000b'), 'ab');
  assert.equal(Core.csvEscapeCell(null), '');
  assert.equal(Core.csvEscapeCell(undefined), '');
  assert.equal(Core.csvEscapeCell(0), '0');
  assert.equal(Core.csvEscapeCell(false), 'false');
});

test('CSV escaping never leaves a formula introducer as the first character after escaping', () => {
  const alphabet = ['=', '+', '-', '@', ' =', '\t+', '\n-', '  @'];
  for (const input of alphabet) {
    const escaped = Core.csvEscapeCell(input);
    assert.ok(escaped[0] === "'" || escaped.startsWith('"\''), JSON.stringify(escaped));
    assert.equal(/^\s*[=+\-@]/.test(escaped), false);
  }
});

test('hostile room names are formula-escaped in the generated plan CSV', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 900;
  scenario.rooms = scenario.rooms.slice(0, 3);
  scenario.rooms[1].name = '=2+2';
  scenario.rooms[2].name = '@cmd /c calc';
  const csv = Core.buildPlanCsv(Core.planCampus(scenario));
  assert.ok(csv.includes("'=2+2"));
  assert.ok(csv.includes("'@cmd /c calc"));
  assert.equal(csv.includes('\n=2+2'), false);
  assert.equal(csv.includes('\n@cmd'), false);
});

test('commas and quotes in hostile room names remain inside quoted CSV cells', () => {
  const scenario = Core.defaultScenario();
  scenario.budget = 900;
  scenario.rooms = scenario.rooms.slice(0, 2);
  scenario.rooms[0].name = 'Wing "A", north';
  const csv = Core.buildPlanCsv(Core.planCampus(scenario));
  assert.ok(csv.includes('"Wing ""A"", north"'));
});

test('control characters are removed from room names before CSV generation', () => {
  const scenario = Core.defaultScenario();
  scenario.rooms[0].name = 'Wing A\nsecond line\u0000';
  const csv = Core.buildPlanCsv(Core.planCampus(scenario));
  assert.equal(csv.includes('Wing A\nsecond line'), false);
  assert.equal(csv.includes('\u0000'), false);
  assert.ok(csv.includes('Wing Asecond line'));
});

test('generated CSV has the documented headers, summary rows and CRLF line endings', () => {
  const plan = Core.planCampus(Core.defaultScenario());
  const csv = Core.buildPlanCsv(plan);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'rank,room,room_type,students,hours_per_day,baseline_pm25,final_pm25,target_met,merv13_upgrade,commercial_hepa_units,box_filter_units,first_year_cost_low,first_year_cost_mid,first_year_cost_high,recurring_cost_mid,threshold_exposure_reduction_index,roi_per_1000_dollars');
  assert.ok(csv.includes('\r\nmetric,value\r\n'));
  assert.ok(csv.includes('\r\nbudget,1500\r\n'));
  assert.ok(csv.includes('\r\noutdoor_pm25_input,148.6\r\n'));
  assert.ok(csv.includes('\r\noutdoor_pm25_aqi_truncated,148.6\r\n'));
  assert.equal(csv.includes('\r\noutdoor_pm25,'), false);
  assert.ok(csv.includes('\r\ncost_case,mid\r\n'));
  assert.ok(csv.includes('\r\nbox_filter_kits_allowed,no\r\n'));
  assert.ok(csv.includes('\r\nraw_exposure_reduction_index,'));
  assert.ok(csv.includes('\r\nthreshold_exposure_reduction_index,'));
  assert.equal(csv.includes('\r\nexposure_reduction_index,'), false);
  assert.ok(csv.includes('Modeled planning estimates only, not quotes, measurements or medical advice.'));
  assert.ok(csv.endsWith('\r\n'));
  assert.ok(lines.length >= 10);
});

test('raw and threshold exposure rows remain distinct when rooms cross the target', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 38.2;
  scenario.budget = 5000;
  const plan = Core.planCampus(scenario);
  assert.ok(plan.summary.exposureReduction > plan.summary.thresholdBenefit);
  const csv = Core.buildPlanCsv(plan);
  assert.ok(csv.includes(`raw_exposure_reduction_index,${Core.round2(plan.summary.exposureReduction)}`));
  assert.ok(csv.includes(`threshold_exposure_reduction_index,${Core.round2(plan.summary.thresholdBenefit)}`));
});

test('CSV preserves the raw outdoor input separately from the AQI-truncated value', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 38.27;
  scenario.budget = 5000;
  const csv = Core.buildPlanCsv(Core.planCampus(scenario));
  assert.ok(csv.includes('\r\noutdoor_pm25_input,38.27\r\n'));
  assert.ok(csv.includes('\r\noutdoor_pm25_aqi_truncated,38.2\r\n'));
});

test('CSV final PM2.5 does not show 9 with target_met no near the strict target', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 47.5;
  scenario.budget = 5000;
  const csv = Core.buildPlanCsv(Core.planCampus(scenario));
  const library = csv.split('\r\n').find((line) => line.includes(',Library,'));
  assert.ok(library, 'Library row exists');
  assert.ok(library.includes(',9.01,no,'), library);
  assert.equal(library.includes(',9,no,'), false);
});

test('generated CSV is deterministic for identical plans', () => {
  const scenario = Core.defaultScenario();
  const one = Core.buildPlanCsv(Core.planCampus(scenario));
  const two = Core.buildPlanCsv(Core.planCampus(JSON.parse(JSON.stringify(scenario))));
  assert.equal(one, two);
});

test('invalid input produces an empty CSV rather than a false allocation export', () => {
  const scenario = Core.defaultScenario();
  scenario.outdoorPm25 = 'not-a-number';
  assert.equal(Core.buildPlanCsv(Core.planCampus(scenario)), '');
});

test('CSV escaping preserves strict finite numbers including negatives without apostrophe prefix', () => {
  // Strict finite numbers matching /^-?\d+(\.\d+)?$/ are safe and stay unprefixed.
  assert.equal(Core.csvEscapeCell('-5'), '-5');
  assert.equal(Core.csvEscapeCell('-2.5'), '-2.5');
  assert.equal(Core.csvEscapeCell('0'), '0');
  assert.equal(Core.csvEscapeCell('42'), '42');
  assert.equal(Core.csvEscapeCell('3.14'), '3.14');
  assert.equal(Core.csvEscapeCell(-5), '-5');
  assert.equal(Core.csvEscapeCell(0), '0');
  assert.equal(Core.csvEscapeCell(2.5), '2.5');
  assert.equal(Core.csvEscapeCell(-0.001), '-0.001');
});

test('CSV escaping still neutralizes formula strings while preserving strict numbers', () => {
  // Formula strings are apostrophe-prefixed even though they may start with - or +.
  assert.equal(Core.csvEscapeCell('-2+3'), "'-2+3");
  assert.equal(Core.csvEscapeCell('+1+1'), "'+1+1");
  assert.equal(Core.csvEscapeCell('=cmd'), "'=cmd");
  assert.equal(Core.csvEscapeCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(Core.csvEscapeCell('=2+2'), "'=2+2");
  // Leading tab and carriage return are formula-trigger characters per OWASP.
  assert.equal(Core.csvEscapeCell('\tcmd'), "'\tcmd");
  // A leading CR is apostrophe-prefixed and also CSV-quoted because CR forces quoting.
  assert.equal(Core.csvEscapeCell('\rcmd'), '"\'\rcmd"');
  assert.equal(Core.csvEscapeCell('\t=cmd'), "'\t=cmd");
  // A bare minus or plus (not a strict finite number) is still neutralized.
  assert.equal(Core.csvEscapeCell('-'), "'-");
  assert.equal(Core.csvEscapeCell('+'), "'+");
  // Whitespace followed by a formula character is still neutralized.
  assert.equal(Core.csvEscapeCell(' =2+2'), "' =2+2");
});

test('both spreadsheet exports protect full-width formula prefixes without changing the room label', () => {
  const Memo = require('../js/memo-builder.js');
  for (const prefix of ['\uff1d', '\uff0b', '\uff0d', '\uff20']) {
    const name = prefix + '1+2';
    const plan = Core.planCampus({ rooms: [{ name }] });
    assert.equal(plan.summary.rows[0].room.name, name);
    assert.equal(Core.csvEscapeCell('  ' + name), "'  " + name);
    assert.ok(Core.buildPlanCsv(plan).includes(",'" + name + ','));
    assert.ok(Memo.buildProcurementCsv(plan).includes("_room,'" + name + '\r\n'));
  }
  assert.equal(Core.csvEscapeCell('\ntext'), '"\'\ntext"');
  assert.equal(Core.csvEscapeCell('-12.5'), '-12.5');
});

test('semicolon-delimited spreadsheets keep embedded formula text inside the room cell', () => {
  assert.equal(Core.csvEscapeCell('x;=1+1'), '"x;=1+1"');
  const scenario = Core.defaultScenario();
  scenario.rooms[0].name = 'x;=1+1';
  assert.match(Core.buildPlanCsv(Core.planCampus(scenario)), /,"x;=1\+1",/);
});
