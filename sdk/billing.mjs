// SPDX-License-Identifier: MIT
const isId = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const positive = (n, max = 2147483647) => Number.isSafeInteger(n) && n > 0 && n <= max;
const isMinor = n => Number.isSafeInteger(n) && n >= 0 && n <= 10_000_000_000;
const isText = (s, max) => typeof s === 'string' && !!s.trim() && s.length <= max;
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const bindingIds = ['organizationId', 'connectionId', 'branchId'];
function check(ok, field) {
  if (!ok) throw new Error('Invalid KERFINE ' + field + '.');
}
function bindingCheck(value, expected) {
  check(bindingIds.every(k => isId(value?.[k])) && ['sandbox', 'live'].includes(value.environment), 'binding');
  if (expected) check([...bindingIds, 'environment'].every(k => value[k] === expected[k]), 'connection or environment');
}
function fields(value, names) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => names.includes(key));
}
function validateOrder(p) {
  bindingCheck(p);
  check(fields(p, [...bindingIds, 'environment', 'externalOrderId', 'revision', 'currency', 'agreedGrossMinor',
    'serviceDate', 'requestedDueDate', 'customer', 'lines']), 'order fields');
  check(isId(p.externalOrderId) && positive(p.revision), 'order reference');
  check(isDate(p.serviceDate) && isDate(p.requestedDueDate), 'order date');
  const b = p.customer;
  check(fields(b, ['name','address','ico','dic']) && isText(b.name,180) && isText(b.address,240) &&
    (!('ico' in b) || typeof b.ico === 'string' && /^\d{8}$/.test(b.ico)) &&
    (!('dic' in b) || typeof b.dic === 'string' && /^CZ\d{8,10}$/.test(b.dic)), 'customer');
  check(Array.isArray(p.lines) && positive(p.lines.length,40), 'lines');
  const ids = new Set();
  let total = 0;
  for (const l of p.lines) {
    check(fields(l, ['lineId', 'description', 'quantity', 'unit', 'unitGrossMinor']) && isId(l.lineId) &&
      !ids.has(l.lineId) && isText(l.description,400) && ['ks','hod','služba'].includes(l.unit) &&
      positive(l.quantity,100000) && isMinor(l.unitGrossMinor), 'line');
    ids.add(l.lineId);
    total += l.quantity * l.unitGrossMinor;
  }
  check(p.currency === 'CZK' && isMinor(total) && total > 0 && p.agreedGrossMinor === total, 'agreed amount');
}
const timestamp = s => typeof s === 'string' && Number.isFinite(Date.parse(s));
function evidence(value) {
  const documents = new Set(), payments = new Set();
  let applied = 0;
  for (const p of value.payments) {
    check(fields(p,['paymentId','method','amountMinor','refundedMinor','state','confirmedAt']) &&
      isId(p.paymentId) && !payments.has(p.paymentId) && ['cash','bank','card','other'].includes(p.method) &&
      isMinor(p.amountMinor) && p.amountMinor > 0 && isMinor(p.refundedMinor) && p.refundedMinor <= p.amountMinor &&
      timestamp(p.confirmedAt) && (p.state === 'reversed' ||
        p.state === (p.refundedMinor === p.amountMinor ? 'refunded' : p.refundedMinor ? 'partially_refunded' : 'confirmed')),
      'payment');
    payments.add(p.paymentId);
    if (p.state !== 'reversed') applied += p.amountMinor - p.refundedMinor;
  }
  for (const d of value.documents) {
    check(fields(d,['documentId','kind','number','state','amountMinor','effect','issuedAt','fileAvailable','paymentId','relatedDocumentId']) &&
      isId(d.documentId) && !documents.has(d.documentId) && isText(d.number,120) &&
      ['invoice','payment_receipt','service_confirmation','cash_receipt','advance_request','advance_tax_document','correction'].includes(d.kind) &&
      ['issued','cancelled','corrected'].includes(d.state) && ['charge','credit','evidence'].includes(d.effect) &&
      isMinor(d.amountMinor) && timestamp(d.issuedAt) && typeof d.fileAvailable === 'boolean' &&
      (!('paymentId' in d) || isId(d.paymentId)) && (!('relatedDocumentId' in d) || isId(d.relatedDocumentId)),
      'document');
    documents.add(d.documentId);
  }
  if (value.reconciliation === 'matched') {
    const balance = value.invoicedMinor - applied;
    check(value.appliedMinor === applied && value.outstandingMinor === Math.max(0,balance) &&
      value.creditMinor === Math.max(0,-balance), 'payment balance');
  }
}
function summary(value, expected, {requestId,externalOrderId,revision,agreedGrossMinor}) {
  bindingCheck(value, expected);
  check(isId(value.requestId) && (!requestId || requestId === value.requestId) && positive(value.version) &&
    isId(value.externalOrderId) && positive(value.revision) && (!externalOrderId ||
      externalOrderId === value.externalOrderId && revision === value.revision), 'request reference');
  check(value.currency === 'CZK' && ['agreedGrossMinor','appliedMinor','outstandingMinor','invoicedMinor','creditMinor']
    .every(k => isMinor(value[k])) && value.agreedGrossMinor > 0 &&
    (agreedGrossMinor === undefined || agreedGrossMinor === value.agreedGrossMinor), 'summary amounts');
  check(['draft','issued','cancelled','deleted','conflict','superseded'].includes(value.documentState) &&
    ['unpaid','partial','paid','overpaid','partially_refunded','refunded','reversed','unverified'].includes(value.paymentState) &&
    ['matched','review_required','unavailable'].includes(value.reconciliation) &&
    Array.isArray(value.documents) && Array.isArray(value.payments) &&
    timestamp(value.updatedAt), 'summary state');
  evidence(value);
  if ('reviewPath' in value) check(isText(value.reviewPath,512) && /^\/app(?:[/?].*)?$/.test(value.reviewPath), 'review path');
  return value;
}
const eventTypes = new Set(['draft_created','draft_deleted','invoice_issued','payment_recorded','payment_reversed',
  'payment_refunded','receipt_issued','document_corrected','document_cancelled','conflict','updated'].map(t => 'billing.'+t));
function validateEvent(e, expected) {
  bindingCheck(e, expected);
  check(fields(e, [...bindingIds,'environment','eventId','eventType','requestId','version','sequence','occurredAt']) &&
    isId(e.eventId) && eventTypes.has(e.eventType) && isId(e.requestId) && positive(e.version) &&
    positive(e.sequence, Number.MAX_SAFE_INTEGER) && typeof e.occurredAt === 'string' &&
    Number.isFinite(Date.parse(e.occurredAt)), 'event');
  return e;
}

export class KerfineHttpError extends Error {
  constructor(status, problem, retryAfter) {
    super('KERFINE HTTP ' + status + '. Check scopes, expiry, limits and hosting access.');
    this.name = 'KerfineHttpError';
    this.status = status;
    this.retryable = status === 429 || status >= 500;
    if (problem?.status === status && isId(problem.code) && isId(problem.traceId)) {
      this.code = problem.code;
      this.traceId = problem.traceId;
      this.retryable = this.retryable && problem.retryable !== false;
      if (typeof problem.field === 'string' && /^[\w.[\]-]{1,160}$/.test(problem.field)) this.field = problem.field;
    }
    if (retryAfter != null) {
      const ms = /^\d+$/.test(retryAfter) ? Number(retryAfter)*1000 : Date.parse(retryAfter) - Date.now();
      if (Number.isSafeInteger(ms)) this.retryAfterMs = Math.max(0, ms);
    }
  }
}
export async function upstreamError(response) {
  let problem;
  if (response.headers.get('content-type')?.split(';')[0] === 'application/problem+json') {
    try { problem = await response.json(); } catch { /* Omit malformed responses. */ }
  }
  return new KerfineHttpError(response.status, problem, response.headers.get('retry-after'));
}

export function billingClient(request, binding) {
  // The trusted installation is read once. Never derive it from a webhook.
  const expected = binding === undefined ? undefined : { ...binding };
  if (expected) bindingCheck(expected);
  async function getBillingContext() {
    const ctx = await request('billing/context');
    bindingCheck(ctx, expected);
    check(isId(ctx.applicationId) && (expected?.applicationId === undefined || ctx.applicationId === expected.applicationId) &&
      Array.isArray(ctx.grants) && ctx.grants.includes('billing:read') && Array.isArray(ctx.currencies) &&
      positive(ctx.maxLines,40) && Array.isArray(ctx.capabilities), 'context');
    return ctx;
  }
  return {
    getBillingContext,
    async prepareBillingRequest(order, key) {
      check(typeof key === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(key), 'idempotency key');
      // Serialize once before preflight. In-flight changes cannot replace the verified customer or items.
      const copy = JSON.parse(JSON.stringify(order));
      validateOrder(copy);
      const ctx = await getBillingContext();
      bindingCheck(copy,ctx);
      check(ctx.grants.includes('billing:prepare') && ctx.currencies.includes(copy.currency) &&
        ctx.maxLines >= copy.lines.length, 'preparation grant or limits');
      return summary(await request('billing/requests','POST',copy,key),ctx,copy);
    },
    async lookupBillingRequest(externalOrderId,revision) {
      check(isId(externalOrderId) && positive(revision), 'order reference');
      const query = new URLSearchParams({externalOrderId, revision:String(revision)});
      return summary(await request('billing/requests/lookup?'+query),expected,{externalOrderId,revision});
    },
    async getBillingRequest(requestId) {
      check(isId(requestId) && requestId !== 'lookup','request ID');
      return summary(await request('billing/requests/'+requestId),expected,{requestId});
    },
    async listBillingChanges({cursor,limit=50}={}) {
      check(positive(limit,100) && (cursor === undefined || isText(cursor,2048)), 'cursor or limit');
      const q = new URLSearchParams({limit:String(limit)});
      if (cursor !== undefined) q.set('cursor', cursor);
      const page = await request('billing/changes?'+q);
      check(isText(page?.nextCursor,2048) && typeof page.hasMore === 'boolean' &&
        Array.isArray(page.events) && page.events.length <= limit &&
        !(page.hasMore && (cursor === page.nextCursor || !page.events.length)), 'changes');
      let last = 0;
      for (const event of page.events) {
        validateEvent(event,expected);
        check(event.sequence > last,'event sequence');
        last = event.sequence;
      }
      return page;
    },
    async downloadBillingDocument(requestId,documentId) {
      check(isId(requestId) && isId(documentId),'document reference');
      if (expected) check((await getBillingContext()).grants.includes('billing:files'), 'files grant');
      return request('billing/requests/'+requestId+'/documents/'+documentId+'/file','GET',undefined,undefined,true);
    },
  };
}

/** Verify the exact bytes before decoding any JSON. Insert eventId durably before acknowledging. */
export async function verifyBillingWebhook({rawBody, headers, secret, binding}) {
  if (typeof window !== 'undefined') throw new Error('Verify webhooks only on your server.');
  const expected = { ...binding };
  bindingCheck(expected);
  const bytes = rawBody instanceof Uint8Array ? new Uint8Array(rawBody) : new Uint8Array(
    rawBody instanceof ArrayBuffer ? rawBody.slice(0) : 0);
  const h = new Headers(headers);
  const id = h.get('webhook-id'), ts = h.get('webhook-timestamp'), signatures = h.get('webhook-signature');
  const invalid = () => { throw new Error('Invalid KERFINE webhook.'); };
  if (!bytes.length || bytes.length > 8192 || !isId(id) || !ts || !/^\d{1,12}$/.test(ts) ||
      Math.abs(Math.floor(Date.now()/1000)-Number(ts)) > 300 || !isText(signatures,1024) ||
      typeof secret !== 'string' || !/^whsec_[A-Za-z0-9+/]{43}=$/.test(secret)) invalid();
  const raw = atob(secret.slice(6));
  if (btoa(raw) !== secret.slice(6)) invalid();
  const key = await crypto.subtle.importKey('raw',Uint8Array.from(raw,c=>c.charCodeAt(0)),
    {name:'HMAC', hash:'SHA-256'},false,['verify']);
  const prefix = new TextEncoder().encode(id + '.' + ts + '.');
  const signed = new Uint8Array(prefix.length + bytes.length);
  signed.set(prefix); signed.set(bytes,prefix.length);
  for (const s of signatures.split(' ')) {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(s)) continue;
    const bin = atob(s.slice(3));
    if (btoa(bin) !== s.slice(3)) continue;
    if (await crypto.subtle.verify('HMAC',key,Uint8Array.from(bin,c=>c.charCodeAt(0)),signed)) {
      let event;
      try { event = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); } catch { invalid(); }
      if (event?.eventId !== id) invalid();
      return validateEvent(event,expected);
    }
  }
  invalid();
}
