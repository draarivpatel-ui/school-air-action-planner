import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// This file intentionally contains exactly one test. The nested TAP run covers every
// other test file, so adding this one test gives the full live total.
test('TAP summary is clean and the README unit count is exact', () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.test.mjs') && f !== 'test-counts.test.mjs').sort().map((f) => join(dir, f));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', ...files], { encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stderr || run.stdout.slice(-2000));
  const count = (name) => Number((run.stdout.split('\n').find((line) => line.startsWith(`# ${name} `)) || '').trim().split(' ').pop());
  const tests = count('tests');
  const pass = count('pass');
  const fail = count('fail');
  assert.ok(tests > 0);
  assert.equal(pass, tests);
  assert.equal(fail, 0);
  const liveTotal = tests + 1;
  const readme = readFileSync(join(dir, '..', 'README.md'), 'utf8');
  const m = readme.match(/\*\*Unit tests: (\d+) of (\d+) pass\.\*\*/);
  assert.ok(m, 'README unit count line missing');
  assert.equal(Number(m[1]), liveTotal);
  assert.equal(Number(m[2]), liveTotal);
});
