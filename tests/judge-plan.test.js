'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const ROOT = join(__dirname, '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const README = read('README.md');
const JUDGE_BRIEF = read('docs/judge-brief.md');
const IMPL_GUIDE = read('docs/school-implementation-guide.md');

/* Change 1: README executive summary */

test('README opens with a problem/solution/impact executive summary before the feature list', () => {
  const summaryPos = README.indexOf('## The problem, the solution, and the community impact');
  const featurePos = README.indexOf('## What it does');
  assert.ok(summaryPos > 0, 'executive summary section exists');
  assert.ok(featurePos > summaryPos, 'executive summary precedes the feature list');
});

test('README executive summary names the problem, the solution, and the community impact', () => {
  const summary = README.slice(README.indexOf('## The problem, the solution, and the community impact'), README.indexOf('## What it does'));
  assert.ok(summary.includes('**The problem.**'), 'problem paragraph present');
  assert.ok(summary.includes('**The solution.**'), 'solution paragraph present');
  assert.ok(summary.includes('**The community impact.**'), 'impact paragraph present');
});

test('README executive summary references the judge brief and implementation guide', () => {
  assert.ok(README.includes('docs/judge-brief.md'), 'README links to judge brief');
  assert.ok(README.includes('docs/school-implementation-guide.md'), 'README links to implementation guide');
});

test('README executive summary mentions wildfire smoke and clean-air budget decision', () => {
  const summary = README.slice(README.indexOf('## The problem, the solution, and the community impact'), README.indexOf('## What it does'));
  assert.ok(/wildfire smoke/i.test(summary), 'names wildfire smoke');
  assert.ok(/budget/i.test(summary), 'names the budget constraint');
});

/* Change 2: docs/judge-brief.md */

test('docs/judge-brief.md exists and is non-empty', () => {
  assert.ok(existsSync(join(ROOT, 'docs/judge-brief.md')));
  assert.ok(JUDGE_BRIEF.length > 500, 'judge brief has substantive content');
});

test('judge brief covers problem, solution, innovation, impact, feasibility, and limitations', () => {
  for (const section of ['## The problem', '## The solution', '## What makes it innovative', '## Community impact potential', '## Feasibility', '## Honest limitations']) {
    assert.ok(JUDGE_BRIEF.includes(section), `missing section: ${section}`);
  }
});

test('judge brief states the exact optimizer and whole-dollar accounting', () => {
  assert.ok(/exact/i.test(JUDGE_BRIEF), 'mentions exact optimization');
  assert.ok(/knapsack/i.test(JUDGE_BRIEF), 'names the knapsack problem');
  assert.ok(/whole dollar/i.test(JUDGE_BRIEF), 'states whole-dollar accounting');
});

test('judge brief discloses AI assistance and honest limitations', () => {
  assert.ok(/AI coding tools/i.test(JUDGE_BRIEF), 'discloses AI assistance');
  assert.ok(/not medical advice/i.test(JUDGE_BRIEF), 'states non-medical framing');
  assert.ok(/not been piloted/i.test(JUDGE_BRIEF), 'states no pilot claim');
});

test('judge brief states the test count and accessibility conformance', () => {
  const count = README.match(/Node tests: (\d+) of \1 pass/);
  assert.ok(count && JUDGE_BRIEF.includes(count[0]), 'test count agrees with README');
  assert.ok(/WCAG 2\.1 AA/i.test(JUDGE_BRIEF), 'names WCAG conformance');
});

test('judge brief mentions bilingual support and offline capability', () => {
  assert.ok(/bilingual/i.test(JUDGE_BRIEF), 'mentions bilingual support');
  assert.ok(/offline/i.test(JUDGE_BRIEF), 'mentions offline capability');
});

/* Change 3: docs/school-implementation-guide.md */

test('docs/school-implementation-guide.md exists and is non-empty', () => {
  assert.ok(existsSync(join(ROOT, 'docs/school-implementation-guide.md')));
  assert.ok(IMPL_GUIDE.length > 500, 'implementation guide has substantive content');
});

test('implementation guide lists required inputs: PM2.5 reading, room inventory, budget', () => {
  assert.ok(/PM2\.5 reading/i.test(IMPL_GUIDE), 'names PM2.5 reading input');
  assert.ok(/room inventory/i.test(IMPL_GUIDE), 'names room inventory input');
  assert.ok(/budget/i.test(IMPL_GUIDE), 'names budget input');
});

test('implementation guide provides step-by-step adoption instructions', () => {
  for (const step of ['### Step 1:', '### Step 2:', '### Step 3:', '### Step 4:', '### Step 5:', '### Step 6:']) {
    assert.ok(IMPL_GUIDE.includes(step), `missing ${step}`);
  }
});

test('implementation guide covers interpreting results honestly and next steps', () => {
  assert.ok(IMPL_GUIDE.includes('## Interpreting results honestly'), 'has honest interpretation section');
  assert.ok(IMPL_GUIDE.includes('## Next steps'), 'has next steps section');
  assert.ok(/modeled planning estimates/i.test(IMPL_GUIDE), 'states modeled estimates framing');
  assert.ok(/not medical advice/i.test(IMPL_GUIDE), 'states non-medical framing');
});

test('implementation guide includes a cost reference table', () => {
  assert.ok(IMPL_GUIDE.includes('## Cost reference'), 'has cost reference section');
  assert.ok(IMPL_GUIDE.includes('MERV 13'), 'names MERV 13 costs');
  assert.ok(IMPL_GUIDE.includes('HEPA'), 'names HEPA costs');
});

/* Cross-cutting: all three deliverables are clean */

test('all three deliverables are pure ASCII with zero em dash or en dash', () => {
  for (const [name, content] of [['README.md', README], ['docs/judge-brief.md', JUDGE_BRIEF], ['docs/school-implementation-guide.md', IMPL_GUIDE]]) {
    const buf = Buffer.from(content, 'utf8');
    assert.ok(!buf.includes(Buffer.from([0xe2, 0x80, 0x93])), `${name} has no en dash`);
    assert.ok(!buf.includes(Buffer.from([0xe2, 0x80, 0x94])), `${name} has no em dash`);
  }
});

test('all three deliverables contain no home folder paths or personal emails', () => {
  const PRIVATE = new RegExp(['\\/Us', 'ers\\/', '|@gm', 'ail\\.com', '|agent-perf', '-env'].join(''));
  for (const [name, content] of [['README.md', README], ['docs/judge-brief.md', JUDGE_BRIEF], ['docs/school-implementation-guide.md', IMPL_GUIDE]]) {
    assert.ok(!PRIVATE.test(content), `${name} has no private paths or emails`);
  }
});

test('all three deliverables contain no AI vendor names', () => {
  const VENDORS = /\b(OpenAI|Anthropic|Claude|GPT|ChatGPT|Copilot|GitHub Copilot|Cursor|Gemini|Bard|Llama|Mistral)\b/i;
  for (const [name, content] of [['docs/judge-brief.md', JUDGE_BRIEF], ['docs/school-implementation-guide.md', IMPL_GUIDE]]) {
    assert.ok(!VENDORS.test(content), `${name} has no AI vendor names`);
  }
});

test('judge brief and implementation guide contain no author PII or geography', () => {
  const PII = /\b(Texas|CDT|CST|Aariv|Patel|aarivpatel)\b/i;
  for (const [name, content] of [['docs/judge-brief.md', JUDGE_BRIEF], ['docs/school-implementation-guide.md', IMPL_GUIDE]]) {
    assert.ok(!PII.test(content), `${name} has no author PII or geography`);
  }
});

/* Protected invariants: the default plan numbers are unchanged */

test('default plan still produces the protected spoken numbers', () => {
  const Core = require('../js/core.js');
  const plan = Core.planCampus(Core.defaultScenario());
  const s = plan.summary;
  assert.equal(s.spent, 1498, 'spent is $1,498');
  assert.equal(s.fundedRooms, 4, 'four rooms funded');
  assert.equal(plan.scenario.budget, 1500, 'budget is $1,500');
  assert.equal(s.remaining, 2, '$2 remaining');
  assert.equal(plan.outdoor.aqi, 224, 'AQI is 224');
  assert.equal(plan.outdoor.key, 'very_unhealthy', 'category is Very Unhealthy');
  assert.ok(s.fundedImpact, 'funded impact exists');
  assert.ok(Math.abs(s.fundedImpact.weightedBaselinePm25 - 77.1) < 0.05, 'baseline 77.1');
  assert.ok(Math.abs(s.fundedImpact.weightedFinalPm25 - 32.4) < 0.05, 'final 32.4');
  assert.ok(Math.abs(s.fundedImpact.reductionPct - 58.0) < 0.05, 'reduction 58.0%');
});

test('README unspent example matches the live engine remainder', () => {
  const Core = require('../js/core.js');
  const plan = Core.planCampus(Core.defaultScenario());
  const remaining = plan.summary.remaining;
  const budget = plan.scenario.budget;
  const fmt = (n) => `$${n.toLocaleString('en-US')}`;
  // The README feature list gives a concrete unspent example; it must match the engine.
  assert.ok(
    README.includes(`leaves \`${fmt(remaining)}\` of the \`${fmt(budget)}\` demonstration budget unspent`),
    `README must state \`${fmt(remaining)}\` of the \`${fmt(budget)}\` as the unspent example, matching the engine`
  );
  const smoke = Core.planForSmoke(plan.scenario).summary;
  assert.ok(README.includes(`| 50% | \`${fmt(smoke.spent)}\` |`), 'fine smoke alternative has its own cost');
});

test('budget optimizer invariant: spent never exceeds budget', () => {
  const Core = require('../js/core.js');
  for (const budget of [0, 500, 1000, 1500, 2500, 4000, 6000, 10000]) {
    const scenario = { ...Core.defaultScenario(), budget };
    const plan = Core.planCampus(scenario);
    assert.ok(plan.summary.spent <= budget, `spent ${plan.summary.spent} <= budget ${budget}`);
  }
});

test('EPA 2024 breakpoints 9.0 and 35.4 are unchanged', () => {
  const Core = require('../js/core.js');
  assert.equal(Core.PM25_TARGET, 9.0);
  assert.equal(Core.pm25ToAqi(9.0).key, 'good');
  assert.equal(Core.pm25ToAqi(9.1).key, 'moderate');
  assert.equal(Core.pm25ToAqi(35.4).key, 'moderate');
  assert.equal(Core.pm25ToAqi(35.5).key, 'usg');
});

test('Starbridge pitch opens on the PTA decision and discloses AI within 500 ASCII words', () => {
  const pitch = read('docs/starbridge-pitch.md');
  assert.ok(pitch.startsWith('Which rooms should your PTA fund first for cleaner air?'));
  assert.doesNotMatch(pitch, /[^\x00-\x7f]/);
  assert.ok(pitch.trim().split(/\s+/).length <= 500);
  for (const doc of [pitch, README, JUDGE_BRIEF]) {
    assert.ok(doc.includes('AI coding tools wrote most of the code and tests.'));
    assert.doesNotMatch(doc, /under ten minutes|cold-and-flu|least advocacy|guesswork|Film #5/i);
  }
});
