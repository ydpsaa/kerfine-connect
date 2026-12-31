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

test('allocates ties in order, preserves the total and skips zero weights', () => {
  assert.deepEqual(calculate(example).sharesMinor, [33334, 33333, 33333]);
  assert.deepEqual(calculate(example).extraUnitPositions, [1]);
  for (const totalMinor of [0, 1, 2, 10, 203, 9999999999, 10000000000]) {
    for (const weights of [[0, 3, 1], [1], [1, 1, 1], [999999, 1000000, 0, 1], Array(50).fill(1000000)]) {
      const { sharesMinor } = calculate({ currency: 'EUR', totalMinor, weights });
      assert.equal(sharesMinor.reduce((s, v) => s + v, 0), totalMinor);
      const sum = BigInt(weights.reduce((s, w) => s + w, 0));
      sharesMinor.forEach((v, i) => {
        const product = BigInt(totalMinor) * BigInt(weights[i]);
        assert.ok(BigInt(v) === product / sum || BigInt(v) === (product + sum - 1n) / sum);
        if (!weights[i]) assert.equal(v, 0);
      });
    }
  }
});
test('rejects bad weights and totals', () => {
  for (const weights of [[], [0], [1, -1], [0.1], [1000001], ['2'], Array(51).fill(1)]) {
    assert.throws(() => calculate({ ...example, weights }));
  }
  for (const totalMinor of [-1, 0.5, 10000000001, NaN]) {
    assert.throws(() => calculate({ ...example, totalMinor }));
  }
});
