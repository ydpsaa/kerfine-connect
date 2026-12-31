// SPDX-License-Identifier: MIT
import { billingClient, upstreamError } from './billing.mjs';
export { verifyBillingWebhook, KerfineHttpError } from './billing.mjs';

// Pure helpers use integer minor units; no network, telemetry or storage.
const MAX = 100_000_000_00;
function integer(value, max = MAX) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new Error('Použij platnou nezápornou částku.');
  return value;
}
/** Convert a decimal string to integer cents without floating point rounding. */
export function toMinor(value) {
  const text = String(value).trim().replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) throw new Error('Částka musí mít nejvýše dvě desetinná místa.');
  const [whole, fraction = ''] = text.split('.');
  return integer(Number(whole) * 100 + Number(fraction.padEnd(2, '0')));
}
/** Allocate every cent using largest remainders, ties in participant order. */
export function splitMinor(total, weights) {
  integer(total);
  if (!Array.isArray(weights) || weights.length < 1 || weights.length > 50) throw new Error('Zadej 1–50 účastníků.');
  weights.forEach(w => integer(w, 1000000));
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) throw new Error('Alespoň jeden podíl musí být kladný.');
  const parts = weights.map((w, i) => {
    const product = BigInt(total) * BigInt(w);
    return { i, value: Number(product / BigInt(sum)), remainder: product % BigInt(sum) };
  });
  let left = total - parts.reduce((a, p) => a + p.value, 0);
  const order = [...parts].sort((a, b) => a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1);
  for (const p of order) if (left-- > 0) parts[p.i].value++;
  return parts.map(p => p.value);
}
/** Round one time-based service total to cents, half up. */
export function timeMinor(minutes, hourlyMinor) {
  integer(minutes, 600000); integer(hourlyMinor, 100000000);
  const result = Number((BigInt(minutes) * BigInt(hourlyMinor) + BigInt(30)) / BigInt(60));
  return integer(result);
}
/** Validate a portable work estimate. No supplier, tax status or payment details. */
export function parseWorkBrief(value) {
  if (!value || !['kerfine.work.v1', 'kerinvoice.work.v1'].includes(value.format)) throw new Error('Neznámý formát podkladu.');
  if (!['CZK', 'EUR'].includes(value.currency)) throw new Error('Vyber CZK nebo EUR.');
  const clean = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max) : '';
  const client = clean(value.client, 180), description = clean(value.description, 300);
  if (!client || !description) throw new Error('Doplň klienta a popis služby.');
  if (!value.minutes) throw new Error('Doplň odpracovaný čas.');
  const amountMinor = timeMinor(value.minutes, value.hourlyMinor);
  return { format: 'kerfine.work.v1', client, description, currency: value.currency, minutes: value.minutes, hourlyMinor: value.hourlyMinor, amountMinor };
}

/** Server-side REST client. The key belongs to KERFINE, not an LLM provider. */
export function createKerfineClient({ baseUrl, apiKey, fetchImpl = fetch, binding }) {
  if (typeof window !== 'undefined') throw new Error('Use API keys only on your server.');
  const url = new URL(baseUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) throw new Error('Use an HTTPS origin for baseUrl.');
  if (typeof apiKey !== 'string' || !/^ki_[a-zA-Z0-9_-]{40,100}$/.test(apiKey)) throw new Error('Invalid KERFINE key.');
  async function request(path, method = 'GET', body, idempotencyKey, pdf = false) {
    const response = await fetchImpl(url.origin + '/api/v1/' + path, {
      method, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Accept: pdf ? 'application/pdf' : 'application/json', Authorization: 'Bearer ' + apiKey, ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    // Never include upstream HTML or credentials in thrown errors.
    if (!response.ok) throw await upstreamError(response);
    if (response.redirected) throw new Error('Unexpected redirect from KERFINE.');
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (pdf) {
      if (response.status !== 200 || mime !== 'application/pdf') throw new Error('Expected PDF from KERFINE.');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Invalid KERFINE PDF.');
      return bytes;
    }
    if (mime !== 'application/json') throw new Error('Expected JSON from KERFINE.');
    try { return await response.json(); } catch { throw new Error('Invalid KERFINE JSON.'); }
  }
  function paging(options = {}) {
    const { limit = 50, offset = 0 } = options;
    integer(limit, 100); integer(offset, 100000);
    if (!limit) throw new Error('limit must be 1–100.');
    return '?limit=' + limit + '&offset=' + offset;
  }
  return Object.freeze({
    ...billingClient(request, binding),
    sync: ({entity='invoices',cursor,limit=50}={}) => {
      if(!['clients','invoices','documents'].includes(entity))throw new Error('Invalid sync entity.');
      integer(limit,100);if(!limit)throw new Error('limit must be 1–100.');
      if(cursor!==undefined&&(typeof cursor!=='string'||!cursor||cursor.length>4000))throw new Error('Invalid sync cursor.');
      const query=new URLSearchParams({entity,limit:String(limit)});if(cursor)query.set('cursor',cursor);
      return request('sync?'+query);
    },
    clients: options => request('clients' + paging(options)),
    invoices: options => request('invoices' + paging(options)),
    documents: options => request('documents' + paging(options)),
    prepareDraft: (draft, requestId) => {
      if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(requestId)) throw new Error('Use a stable idempotency key, 8–100 characters.');
      return request('drafts', 'POST', draft, requestId);
    },
  });
}
export { beginBillingAuthorization, completeBillingAuthorization } from './oauth.mjs';
