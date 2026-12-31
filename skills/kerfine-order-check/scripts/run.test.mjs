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

test('reconciles lines and reports a one-unit discrepancy with exit status 2', () => {
  const result = calculate(example);
  assert.equal(result.matches, true);
  assert.equal(result.calculatedGrossMinor, 285000);
  assert.deepEqual(result.lines.map(line => line.grossMinor), [185000, 100000]);
  const cmd = run(JSON.stringify({ ...example, agreedGrossMinor: 284999 }));
  assert.equal(cmd.status, 2);
  assert.equal(JSON.parse(cmd.stdout).differenceMinor, 1);
  assert.equal(calculate({ ...example, agreedGrossMinor: 285001 }).differenceMinor, -1);
});
test('rejects duplicate lines, invalid quantities and over-limit orders', () => {
  const line = example.lines[0];
  const checkLines = lines => calculate({ ...example, lines });
  for (const lines of [[], [line, line], Array(41).fill(line), [null]]) {
    assert.throws(() => checkLines(lines));
  }
  for (const patch of [{ quantity: 0 }, { quantity: 1.5 }, { unit: 'box' }, { lineId: '' },
    { description: '' }, { unitGrossMinor: -1 }, { unitGrossMinor: 0 }, { unitGrossMinor: 10000000000 }]) {
    assert.throws(() => checkLines([{ ...line, ...patch }]));
  }
});
