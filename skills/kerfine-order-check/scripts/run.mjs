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

export function calculate(order) {
  fields(order, ['currency', 'agreedGrossMinor', 'lines']);
  check(order.currency === 'CZK', 'Use CZK.');
  integer(order.agreedGrossMinor, 'agreedGrossMinor', 1);
  check(Array.isArray(order.lines) && order.lines.length >= 1 && order.lines.length <= 40,
    'Provide 1 to 40 lines.');
  const seen = new Set();
  let total = 0n;
  const lines = order.lines.map((line, i) => {
    fields(line, ['lineId', 'description', 'quantity', 'unit', 'unitGrossMinor']);
    const { lineId, description, quantity, unit, unitGrossMinor } = line;
    const label = 'Line ' + (i + 1);
    check(typeof lineId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(lineId) && !seen.has(lineId),
      label + ' needs a unique lineId.');
    seen.add(lineId);
    check(typeof description === 'string' && description.trim() && description.length <= 400 &&
      !/[\p{Cc}\p{Cs}]/u.test(description), label + ' needs a short description.');
    check(['ks', 'hod', 'služba'].includes(unit), label + ' has an unsupported unit.');
    integer(quantity, label + ' quantity', 1, 100000);
    integer(unitGrossMinor, label + ' unitGrossMinor');
    const gross = BigInt(quantity) * BigInt(unitGrossMinor);
    total += gross;
    check(total <= BigInt(MAX), label + ' exceeds the order limit.');
    return { lineId, grossMinor: Number(gross) };
  });
  check(total > 0n, 'The total must be positive.');
  const differenceMinor = Number(total) - order.agreedGrossMinor;
  return { currency: order.currency, lines, calculatedGrossMinor: Number(total),
    agreedGrossMinor: order.agreedGrossMinor, differenceMinor, matches: differenceMinor === 0 };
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
    if (result.matches === false) process.exitCode = 2;
  } catch (error) {
    console.error(error instanceof InputError ? error.message : 'Expected one UTF-8 JSON object.');
    process.exitCode = 1;
  }
}
