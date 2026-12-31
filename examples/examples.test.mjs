// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { demo, isSettled } from './demo.mjs';
import { checkConnection } from './check-connection.mjs';

const env = {
  KERFINE_BASE_URL: 'https://example.invalid',
  KERFINE_APPLICATION_ID: 'shop',
  KERFINE_ORGANIZATION_ID: '11111111-1111-4111-8111-111111111111',
  KERFINE_CONNECTION_ID: '22222222-2222-4222-8222-222222222222',
  KERFINE_BRANCH_ID: 'main',
  KERFINE_API_KEY: 'ki_' + randomBytes(32).toString('base64url'),
};
const context = {
  organizationId: env.KERFINE_ORGANIZATION_ID, connectionId: env.KERFINE_CONNECTION_ID,
  applicationId: env.KERFINE_APPLICATION_ID, branchId: env.KERFINE_BRANCH_ID, environment: 'live',
  maxLines: 40, capabilities: ['human_review'], currencies: ['CZK'], grants: ['billing:read'],
};
const spec = {
  openapi: '3.1.0', info: { version: '1.3.0' }, 'x-kerfine-billing': 'live',
  paths: { '/billing/context': { get: {} } }, servers: [{ url: 'https://other.invalid' }],
};

test('offline replay and reversal never use the network', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  const { postStatuses, stages } = await demo();
  assert.deepEqual(postStatuses, [201, 200]);
  assert.deepEqual(stages.map(s => s.settled), [false, true, false]);
  assert.deepEqual(stages.map(s => s.outstandingMinor), [0, 0, 20000]);
});

test('a different order, stale request or mismatched charge never counts as settled', () => {
  const order = { ...context, externalOrderId: 'DEMO', revision: 1, currency: 'CZK', agreedGrossMinor: 20000 };
  const summary = { ...order, requestId: 'one', documentState: 'issued', paymentState: 'paid',
    reconciliation: 'matched', appliedMinor: 20000, invoicedMinor: 20000, creditMinor: 0, outstandingMinor: 0,
    documents: [{ kind: 'invoice', state: 'issued', effect: 'charge', amountMinor: 20000 }] };
  assert.ok(isSettled(summary, order, 'one'));
  for (const patch of [{ externalOrderId: 'other' }, { revision: 2 }, { requestId: 'two' },
    { appliedMinor: 100 }, { creditMinor: 1 }, { documents: [] }, { reconciliation: 'review_required' }]) {
    assert.equal(isSettled({ ...summary, ...patch }, order, 'one'), false);
  }
});

test('every setting is required and malformed inputs fail before network access', async () => {
  let calls = 0;
  const send = () => { calls++; };
  for (const key of Object.keys(env)) await assert.rejects(checkConnection({ ...env, [key]: '' }, send));
  for (const raw of ['http://example.invalid', 'https://user@example.invalid', 'https://example.invalid/path',
    'https://example.invalid?query', 'https://example.invalid#fragment', 'https://example.invalid/..']) {
    await assert.rejects(checkConnection({ ...env, KERFINE_BASE_URL: raw }, send));
  }
  await assert.rejects(checkConnection({ ...env, NODE_TLS_REJECT_UNAUTHORIZED: '0' }, send));
  assert.equal(calls, 0);
});

test('wrong host response, API version or billing mode stops before authorization', async () => {
  for (const response of [new Response('<html/>'), new Response(null, { status: 302 }),
    Response.json({ ...spec, 'x-kerfine-billing': 'sandbox' }), Response.json({ ...spec, paths: {} }),
    Response.json({ ...spec, info: { version: '1.2.0' } }), Response.json({}, { status: 503 })]) {
    const calls = [];
    await assert.rejects(checkConnection(env, async (url, init) => {
      calls.push(new Headers(init.headers).has('authorization'));
      return response;
    }), /No API key was sent/);
    assert.deepEqual(calls, [false]);
  }
});

test('only two GETs to the configured origin, with a key only on the context request', async () => {
  const calls = [];
  const result = await checkConnection(env, async (url, init) => {
    calls.push({ url, init });
    return Response.json(calls.length === 1 ? spec : context);
  });
  assert.deepEqual(calls.map(c => c.url), ['/openapi', '/billing/context'].map(s => env.KERFINE_BASE_URL + '/api/v1' + s));
  for (const { init } of calls) {
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.body, undefined);
  }
  assert.equal(new Headers(calls[0].init.headers).has('authorization'), false);
  assert.ok(new Headers(calls[1].init.headers).get('authorization') === 'Bearer ' + env.KERFINE_API_KEY);
  assert.deepEqual(result, { connected: true, environment: 'live', currency: 'CZK', maxLines: 40, canPrepare: false });
});

test('mismatched bindings, scopes, upstream errors and redirects fail without echoing private text', async () => {
  for (const patch of [{ organizationId: 'other' }, { connectionId: 'other' }, { branchId: 'other' },
    { applicationId: 'other' }, { environment: 'sandbox' }, { grants: [] }, { currencies: ['EUR'] }]) {
    await assert.rejects(checkConnection(env, async url => Response.json(url.endsWith('/openapi')
      ? spec : { ...context, ...patch })), /Cannot confirm the billing context/);
  }
  for (const fail of [() => new Response(env.KERFINE_API_KEY, { status: 403 }),
    () => new Response(null, { status: 302 }), () => { throw new Error(env.KERFINE_API_KEY); }]) {
    await assert.rejects(checkConnection(env, async url => url.endsWith('/openapi') ? Response.json(spec) : fail()),
      err => err.message.includes('Cannot confirm') && !err.message.includes(env.KERFINE_API_KEY));
  }
});
