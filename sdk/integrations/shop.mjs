// Server-side example. Importing this module never starts a server or sends data.
import { createKerfineClient, verifyBillingWebhook } from '../index.mjs';

export function shopClient(options) {
  if (!options.binding?.applicationId || options.binding.environment !== 'sandbox')
    throw new Error('Use an explicitly bound sandbox shop installation.');
  return createKerfineClient(options);
}

// A caller loads the approved snapshot and stable operation key from its private
// outbox. Record the request ID before removing any queued personal details.
export async function submitApprovedOrder(client, snapshot, operationKey, commitAcknowledgement) {
  const request = await client.prepareBillingRequest(snapshot,operationKey);
  await commitAcknowledgement({
    connectionId: request.connectionId, requestId: request.requestId,
    externalOrderId: request.externalOrderId, revision: request.revision,
  });
  return request;
}

// Run inside a trusted server with a private SQLite file and a single consumer
// per installation. Pass an opened DatabaseSync and keep it outside public paths.
export function shopInbox({db, client, binding, secret}) {
  if (!binding?.applicationId || binding.environment !== 'sandbox') throw new Error('Missing shop installation.');
  binding = Object.freeze({ ...binding });
  function verifyInstallation(value, context = false) {
    if (!['organizationId','connectionId','branchId','environment',...(context ? ['applicationId'] : [])]
      .every(k => value[k] === binding[k])) throw new Error('Shop installation mismatch.');
  }
  const scope = JSON.stringify([binding.applicationId, binding.organizationId,
    binding.connectionId, binding.branchId, binding.environment]);
  db.exec(`
    CREATE TABLE IF NOT EXISTS kerfine_inbox (
      scope TEXT NOT NULL, event TEXT NOT NULL, request TEXT NOT NULL,
      version INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(scope,event)
    );
    CREATE TABLE IF NOT EXISTS kerfine_orders (
      scope TEXT NOT NULL, request TEXT NOT NULL, version INTEGER NOT NULL, checked_at TEXT NOT NULL,
      balance INTEGER NOT NULL, paid INTEGER NOT NULL, released INTEGER DEFAULT 0,
      review INTEGER DEFAULT 0, PRIMARY KEY(scope,request)
    );
    CREATE TABLE IF NOT EXISTS kerfine_cursors (scope TEXT PRIMARY KEY, cursor TEXT NOT NULL);
  `);
  const enqueue = e => {
    verifyInstallation(e);
    db.prepare(`INSERT INTO kerfine_inbox(scope,event,request,version)
      VALUES(?,?,?,?) ON CONFLICT(scope,event) DO NOTHING`).run(scope,e.eventId,e.requestId,e.version);
  };
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  async function receive(request) {
    if (request.method !== 'POST') return new Response(null,{status:405});
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
      return new Response(null,{status:415});
    const reader = request.body?.getReader();
    if (!reader) return new Response(null,{status:400});
    const raw = new Uint8Array(8192);
    let at = 0, event;
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        if (at + value.length > raw.length) {
          await reader.cancel();
          return new Response(null,{status:413});
        }
        raw.set(value,at);
        at += value.length;
      }
      event = await verifyBillingWebhook({rawBody:raw.subarray(0,at),headers:request.headers,secret,binding});
    } catch { return new Response(null,{status:401}); }
    finally { reader.releaseLock(); }
    try { enqueue(event); } catch { return new Response(null,{status:503}); }
    return new Response(null,{status:204});
  }
  const getCursor = () => db.prepare('SELECT cursor FROM kerfine_cursors WHERE scope=?').get(scope)?.cursor;
  async function drain() {
    // A replay, a missed notification and an out-of-order delivery converge
    // through the same authoritative GET. No invoice or payment can be written.
    for (;;) {
      const row = db.prepare('SELECT * FROM kerfine_inbox WHERE scope=? AND done=0 LIMIT 1').get(scope);
      if (!row) return;
      const order = await client.getBillingRequest(row.request);
      verifyInstallation(order);
      if (order.version < row.version) throw new Error('Waiting for current KERFINE version.');
      const paid = Number(order.documentState === 'issued' && order.reconciliation === 'matched' &&
        order.paymentState === 'paid' && !order.outstandingMinor && !order.creditMinor &&
        order.appliedMinor === order.invoicedMinor && order.invoicedMinor === order.agreedGrossMinor &&
        order.documents.some(d => d.kind === 'invoice' && d.state === 'issued' &&
          d.effect === 'charge' && d.amountMinor === order.invoicedMinor));
      atomic(()=>{
        db.prepare(`INSERT INTO kerfine_orders(scope,request,version,checked_at,balance,paid) VALUES(?,?,?,?,?,?)
          ON CONFLICT(scope,request) DO UPDATE SET version=excluded.version,checked_at=excluded.checked_at,
            balance=excluded.balance,paid=excluded.paid,review=MAX(review,released AND NOT excluded.paid)
          WHERE excluded.version >= kerfine_orders.version`)
          .run(scope,row.request,order.version,new Date().toISOString(),order.outstandingMinor,paid);
        db.prepare('UPDATE kerfine_inbox SET done=1 WHERE scope=? AND request=? AND version<=?')
          .run(scope,row.request,order.version);
      });
    }
  }
  async function sync() {
    // Poll periodically as well as after notifications. A rejected or expired
    // cursor propagates to the operator. Never advance on a partial failure.
    verifyInstallation(await client.getBillingContext(),true);
    let cursor = getCursor();
    for (;;) {
      const page = await client.listBillingChanges({cursor});
      atomic(()=>page.events.forEach(enqueue));
      await drain();
      db.prepare(`INSERT INTO kerfine_cursors(scope,cursor) VALUES(?,?)
        ON CONFLICT(scope) DO UPDATE SET cursor=excluded.cursor`).run(scope,page.nextCursor);
      cursor = page.nextCursor;
      if (!page.hasMore) return cursor;
    }
  }
  return { receive, drain, sync };
}
