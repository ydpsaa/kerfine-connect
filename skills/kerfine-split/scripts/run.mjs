#!/usr/bin/env node
// SPDX-License-Identifier: MIT
import { pathToFileURL } from 'node:url';

const MAX = 10_000_000_000;
class InputError extends Error {}
function check(ok, message) {
  if (!ok) throw new InputError(message);
}
function fields(value, names) {
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k)),
    'Expected only these fields: ' + names.join(', '));
}
function integer(n, key, min = 0, max = MAX) {
  check(Number.isSafeInteger(n) && n >= min && n <= max,
    key + ' must be a whole number between ' + min + ' and ' + max + '.');
}

export function calculate(input) {
  fields(input, ['currency', 'totalMinor', 'weights']);
  const { currency, totalMinor, weights } = input;
  check(['CZK', 'EUR'].includes(currency), 'Use CZK or EUR.');
  integer(totalMinor, 'totalMinor');
  check(Array.isArray(weights) && weights.length >= 1 && weights.length <= 50,
    'Provide 1 to 50 weights.');
  for (const weight of weights) integer(weight, 'weight', 0, 1000000);
  const sum = weights.reduce((n, w) => n + BigInt(w), 0n);
  check(sum > 0n, 'At least one weight must be positive.');
  const sharesMinor = [];
  const order = weights.map((weight, i) => {
    const product = BigInt(totalMinor) * BigInt(weight);
    sharesMinor.push(Number(product / sum));
    return { i, remainder: product % sum };
  });
  const leftover = totalMinor - sharesMinor.reduce((n, value) => n + value, 0);
  order.sort((a, b) => Number(b.remainder - a.remainder) || a.i - b.i);
  const extraUnitPositions = [];
  for (const { i } of order.slice(0, leftover)) {
    sharesMinor[i]++;
    extraUnitPositions.push(i + 1);
  }
  return { currency, totalMinor, sharesMinor, extraUnitPositions };
}

// Reject duplicate keys and fractional tokens before JS can silently round a number.
async function input() {
  check(process.argv.length === 2 && !process.stdin.isTTY, 'Use node scripts/run.mjs < example.json');
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    check(size <= 131072, 'Input exceeds 128 KiB.');
    chunks.push(chunk);
  }
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  let keys = 0;
  const data = JSON.parse(raw, (key, value, context) => {
    if (typeof value === 'number') check(/^\d+$/.test(context?.source), 'Use nonnegative integer tokens.');
    if (value && typeof value === 'object' && !Array.isArray(value)) keys += Object.keys(value).length;
    return value;
  });
  const colons = raw.replace(/"(?:\\.|[^"\\])*"/g, '').split(':').length - 1;
  check(keys === colons, 'Duplicate JSON keys.');
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = calculate(await input());
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof InputError ? error.message : 'Expected one UTF-8 JSON object.');
    process.exitCode = 1;
  }
}
