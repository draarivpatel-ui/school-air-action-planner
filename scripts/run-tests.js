'use strict';

const { spawnSync } = require('node:child_process');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const testDir = join(root, 'tests');
const files = readdirSync(testDir)
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => join(testDir, name));

const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], { encoding: 'utf8' });
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) {
  console.error(`TEST RUNNER ERROR  ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status === null ? 1 : result.status);

function summaryCount(label, output) {
  const match = output.match(new RegExp(`(?:ℹ|#)\\s+${label}\\s+(\\d+)`));
  return match ? Number(match[1]) : null;
}

const output = `${result.stdout}\n${result.stderr}`;
const total = summaryCount('tests', output);
const passed = summaryCount('pass', output);
if (!Number.isInteger(total) || !Number.isInteger(passed) || passed !== total) {
  console.error(`TEST COUNT ERROR  could not verify a complete pass count (tests ${total}, pass ${passed})`);
  process.exit(1);
}

const expected = `Node tests: ${passed} of ${total} pass`;
for (const file of ['README.md', 'docs/judge-brief.md']) {
  const content = readFileSync(join(root, file), 'utf8');
  if (!content.includes(expected)) {
    console.error(`TEST COUNT ERROR  ${file} does not contain "${expected}"`);
    process.exit(1);
  }
}
console.log(`TEST COUNT  README and judge brief match ${passed} of ${total} passing tests`);
