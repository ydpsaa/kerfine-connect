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

export function calculate(work) {
  fields(work, ['client', 'description', 'currency', 'minutes', 'hourlyMinor']);
  const { client, description, currency, minutes, hourlyMinor } = work;
  for (const [label, value, limit] of [['client', client, 180], ['description', description, 300]]) {
    check(typeof value === 'string' && value.trim() && value.length <= limit &&
      !/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value),
      label + ' must be plain text of 1 to ' + limit + ' characters.');
  }
  check(['CZK', 'EUR'].includes(currency), 'Use CZK or EUR.');
  integer(minutes, 'minutes', 1, 600000);
  integer(hourlyMinor, 'hourlyMinor', 0, 100000000);
  const amountMinor = Number((BigInt(minutes) * BigInt(hourlyMinor) + 30n) / 60n);
  integer(amountMinor, 'amountMinor');
  return { format: 'kerfine.work.v1', client: client.trim(), description: description.trim(),
    currency, minutes, hourlyMinor, amountMinor };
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
