// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { calculate } from './run.mjs';

const file = fileURLToPath(new URL('./run.mjs', import.meta.url));
const raw = readFileSync(new URL('../example.json', import.meta.url), 'utf8');
const example = JSON.parse(raw);
function run(input) {
  return spawnSync(process.execPath, [file], { input, encoding: 'utf8', timeout: 5000 });
}
test('example runs offline from standard input', () => {
  const cmd = run(raw);
  assert.equal(cmd.status, 0, cmd.stderr);
  assert.deepEqual(JSON.parse(cmd.stdout), calculate(example));
});
test('rejects duplicate keys, rounded decimals and unexpected fields without exposing input', () => {
  const bad = [
    raw.replace('{', '{"currency":"EUR",'),
    raw.replace(/\d+/, '$&.000000000000000001'),
    JSON.stringify({ ...example, privateNote: 'DO-NOT-ECHO' }),
    '{"DO-NOT-ECHO":'
  ];
  for (const input of bad) {
    const cmd = run(input);
    assert.equal(cmd.status, 1);
    assert.equal(cmd.stdout, '');
    assert.doesNotMatch(cmd.stderr, /DO-NOT-ECHO/);
  }
  for (const input of [null, [], {}, { ...example, currency: 'USD' }]) {
    assert.throws(() => calculate(input));
  }
});

test('rounds once, including exact half units, and preserves the import shape', () => {
  assert.deepEqual(calculate(example), { ...example, format: 'kerfine.work.v1', amountMinor: 102917 });
  const result = (minutes, hourlyMinor) => calculate({ ...example, currency: 'EUR', minutes, hourlyMinor });
  assert.equal(result(1, 29).amountMinor, 0);
  assert.equal(result(1, 30).amountMinor, 1);
  assert.equal(result(3, 30).amountMinor, 2);
  assert.equal(result(6000, 100000000).amountMinor, 10000000000);
  assert.equal(calculate({ ...example, description: '  A: "B"  ' }).description, 'A: "B"');
});
test('rejects invalid text, unsupported rates, excess totals and supplied amounts', () => {
  for (const patch of [{ minutes: 0 }, { minutes: 0.5 }, { minutes: 600001 }, { hourlyMinor: '100' },
    { hourlyMinor: -1 }, { hourlyMinor: 100000001 }, { minutes: 6001, hourlyMinor: 100000000 },
    { client: ' ' }, { client: 'x'.repeat(181) }, { description: '<img>' }, { amountMinor: 1 }]) {
    assert.throws(() => calculate({ ...example, ...patch }));
  }
});
