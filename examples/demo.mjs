// SPDX-License-Identifier: MIT
// Run with Node.js. This example deliberately ignores every environment variable.
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createKerfineClient, toMinor } from '../sdk/index.mjs';

const origin = 'https://demo.invalid';
const scope = {
  organizationId: 'demo_company', connectionId: 'demo_shop', branchId: 'main', environment: 'sandbox',
};
const binding = { ...scope, applicationId: 'shop' };
const order = {
  ...scope, externalOrderId: 'DEMO-101', revision: 1, currency: 'CZK',
  serviceDate: '2026-03-02', requestedDueDate: '2026-03-16',
  customer: { name: 'Example customer', address: 'Example Street 1, Sample City' },
  lines: [
    { lineId: 'A', description: 'Notebook', unit: 'ks', quantity: 2, unitGrossMinor: toMinor('95.50') },
    { lineId: 'B', description: 'Gift wrap', unit: 'služba', quantity: 1, unitGrossMinor: toMinor('9.00') },
  ],
  agreedGrossMinor: toMinor('200.00'),
};

// In a real checkout, persist this key alongside the approved order before the first attempt.
const operationKey = 'demo-shop-order-101-v1';

// A zero balance alone is insufficient. A draft also has a zero balance.
export function isSettled(summary, approved, requestId) {
  return ['organizationId', 'connectionId', 'branchId', 'environment', 'externalOrderId',
    'revision', 'currency', 'agreedGrossMinor'].every(k => summary[k] === approved[k]) &&
    summary.requestId === requestId && summary.documentState === 'issued' &&
    summary.reconciliation === 'matched' && summary.paymentState === 'paid' &&
    summary.invoicedMinor === approved.agreedGrossMinor && summary.appliedMinor === approved.agreedGrossMinor &&
    summary.outstandingMinor === 0 && summary.creditMinor === 0 &&
    summary.documents.some(d => d.kind === 'invoice' && d.state === 'issued' &&
      d.effect === 'charge' && d.amountMinor === approved.agreedGrossMinor);
}

// These are three synthetic HTTP responses. The client never issues an invoice or records a payment.
function demoTransport() {
  const requestId = 'demo_request_101';
  const base = {
    ...scope, requestId, currency: order.currency, externalOrderId: order.externalOrderId,
    revision: order.revision, agreedGrossMinor: order.agreedGrossMinor, reconciliation: 'matched',
    creditMinor: 0, outstandingMinor: 0,
  };
  const draft = {
    ...base, version: 1, documentState: 'draft', paymentState: 'unpaid',
    invoicedMinor: 0, appliedMinor: 0, payments: [], documents: [], updatedAt: '2026-03-02T10:00:00Z',
  };
  const issuedAt = '2026-03-02T10:05:00Z';
  const confirmedAt = '2026-03-02T10:10:00Z';
  const amountMinor = order.agreedGrossMinor;
  function invoice(reversed) {
    return {
      ...base, documentState: 'issued', invoicedMinor: amountMinor,
      version: reversed ? 5 : 4, paymentState: reversed ? 'reversed' : 'paid',
      appliedMinor: reversed ? 0 : amountMinor, outstandingMinor: reversed ? amountMinor : 0,
      updatedAt: reversed ? '2026-03-02T10:15:00Z' : confirmedAt,
      payments: [{ paymentId: 'demo_payment', method: 'card', amountMinor, refundedMinor: 0,
        state: reversed ? 'reversed' : 'confirmed', confirmedAt }],
      documents: [
        { documentId: 'demo_invoice', kind: 'invoice', number: 'DEMO-1', amountMinor,
          state: 'issued', effect: 'charge', issuedAt, fileAvailable: true },
        { documentId: 'demo_proof', kind: 'payment_receipt', number: 'DEMO-R1', amountMinor,
          state: reversed ? 'cancelled' : 'issued', effect: 'evidence', issuedAt: confirmedAt,
          paymentId: 'demo_payment', relatedDocumentId: 'demo_invoice', fileAvailable: !reversed },
      ],
    };
  }
  let accepted, reads = 0;
  const statuses = [];
  async function fetchImpl(url, init) {
    const route = new URL(url);
    if (route.origin !== origin || route.search || route.hash) throw new Error('Unexpected demo URL.');
    const path = route.pathname;
    if (init.method === 'GET' && path === '/api/v1/billing/context') {
      return Response.json({ ...binding, grants: ['billing:read', 'billing:prepare'],
        currencies: ['CZK'], maxLines: 40, capabilities: ['integer_quantity', 'gross_pricing', 'human_review'] });
    }
    if (init.method === 'POST' && path === '/api/v1/billing/requests') {
      const key = new Headers(init.headers).get('idempotency-key');
      if (!key || (accepted && (accepted.key !== key || accepted.body !== init.body))) {
        return Response.json({}, { status: 409 });
      }
      const status = accepted ? 200 : 201;
      statuses.push(status);
      accepted = { key, body: init.body };
      return Response.json(draft, { status });
    }
    if (accepted && init.method === 'GET' && path === '/api/v1/billing/requests/' + requestId) {
      return Response.json(invoice(reads++ > 0));
    }
    throw new Error('Unexpected demo request.');
  }
  return { fetchImpl, statuses };
}

export async function demo() {
  const transport = demoTransport();
  const client = createKerfineClient({
    baseUrl: origin, binding, fetchImpl: transport.fetchImpl,
    // Disposable random text satisfies SDK input validation. It cannot authenticate to any service.
    apiKey: 'ki_' + randomBytes(32).toString('base64url'),
  });
  const first = await client.prepareBillingRequest(order, operationKey);
  const retry = await client.prepareBillingRequest(order, operationKey);
  if (retry.requestId !== first.requestId) throw new Error('Unexpected duplicate.');
  const paid = await client.getBillingRequest(first.requestId);
  const reversed = await client.getBillingRequest(first.requestId);
  const stages = [first, paid, reversed].map(s => ({
    document: s.documentState, payment: s.paymentState, outstandingMinor: s.outstandingMinor,
    settled: isSettled(s, order, first.requestId),
  }));
  return { offline: true, order: order.externalOrderId, requestId: first.requestId,
    postStatuses: transport.statuses, stages };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await demo(), null, 2));
}
