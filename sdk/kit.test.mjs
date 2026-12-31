import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toMinor, splitMinor, timeMinor, parseWorkBrief, createKerfineClient } from './index.mjs';
test('decimal input is exact and rejects malformed amounts',()=>{assert.equal(toMinor('0,29'),29);assert.equal(toMinor('5043.33'),504333);for(const v of ['-1','1e3','1.001','NaN','Infinity',''])assert.throws(()=>toMinor(v));});
test('every cent is preserved, including zero weights and unequal shares',()=>{assert.deepEqual(splitMinor(100000,[1,1,1]),[33334,33333,33333]);assert.deepEqual(splitMinor(5,[0,1,2]),[0,2,3]);for(let total=0;total<1100;total++)for(const w of [[1,1,1],[2,9,0,3],[1,1]]){const s=splitMinor(total,w);assert.equal(s.reduce((a,b)=>a+b,0),total);assert.ok(s.every(Number.isInteger));}assert.throws(()=>splitMinor(10,[0,0]));assert.throws(()=>splitMinor(10,[1,-1]));});
test('time calculation preserves a rounded total, rejects overflow',()=>{assert.equal(timeMinor(890,34000),504333);assert.equal(timeMinor(30,1),1);assert.throws(()=>timeMinor(-1,500));assert.throws(()=>timeMinor(600000,100000000));});
test('brief recalculates amounts and strips ownership/payment data',()=>{const b=parseWorkBrief({format:'kerfine.work.v1',client:'Example',description:'<Consulting>',currency:'CZK',minutes:890,hourlyMinor:34000,amountMinor:1,userId:'other',supplier:{account:'x'}});assert.equal(b.amountMinor,504333);assert.equal(b.description,'Consulting');assert.equal(b.userId,undefined);assert.equal(b.supplier,undefined);assert.throws(()=>parseWorkBrief({...b,minutes:0}));assert.throws(()=>parseWorkBrief({...b,format:'future'}));});
test('REST client binds scope URLs, protects redirects and write idempotency',async()=>{const seen=[];const ki=createKerfineClient({baseUrl:'https://example.com',apiKey:'ki_'+'a'.repeat(43),fetchImpl:async(...args)=>{seen.push(args);return Response.json({id:'test',data:[],nextOffset:null});}});await ki.invoices({limit:20,offset:40});assert.equal(seen[0][0],'https://example.com/api/v1/invoices?limit=20&offset=40');await ki.prepareDraft({client:'Example'},'request-0001');assert.equal(seen[1][1].headers['Idempotency-Key'],'request-0001');assert.equal(seen[1][1].redirect,'error');assert.throws(()=>ki.prepareDraft({},'bad'));assert.throws(()=>ki.clients({limit:0}));assert.throws(()=>createKerfineClient({baseUrl:'http://example.com',apiKey:'ki_'+'a'.repeat(43)}));});
test('SDK error does not leak server response or retry',async()=>{let calls=0;const ki=createKerfineClient({baseUrl:'https://example.com',apiKey:'ki_'+'a'.repeat(43),fetchImpl:async()=>{calls++;return new Response('sensitive upstream content',{status:403});}});await assert.rejects(ki.invoices(),e=>e.message.includes('403')&&!e.message.includes('sensitive'));assert.equal(calls,1);});
test('cursor sync preserves the opaque cursor and rejects invalid collections',async()=>{let path;const ki=createKerfineClient({baseUrl:'https://example.com',apiKey:'ki_'+'a'.repeat(43),fetchImpl:async url=>{path=url;return Response.json({events:[],nextCursor:'next',hasMore:false})}});await ki.sync({entity:'clients',cursor:'opaque+/=',limit:20});const q=new URL(path).searchParams;assert.equal(q.get('cursor'),'opaque+/=');assert.equal(q.get('entity'),'clients');assert.throws(()=>ki.sync({entity:'payments'}));assert.throws(()=>ki.sync({limit:0}));});
test('n8n starter remains inactive, credential-free and limited to preparing one reviewable draft',async()=>{const {readFile}=await import('node:fs/promises');const w=JSON.parse(await readFile(new URL('./integrations/n8n-order-to-draft.json',import.meta.url),'utf8'));assert.equal(w.active,false);assert.equal(w.nodes[0].type,'n8n-nodes-base.manualTrigger');const n=w.nodes[1],p=n.parameters;assert.equal(w.nodes.length,2);assert.equal(n.credentials,undefined);assert.equal(n.retryOnFail,false);assert.equal(p.url,'https://example.invalid/api/v1/drafts');assert.equal(p.options.redirect.redirect.followRedirects,false);const fixture=JSON.parse(await readFile(new URL('./integrations/order-example.json',import.meta.url),'utf8'));assert.deepEqual(JSON.parse(p.jsonBody),fixture.draft);assert.equal(p.headerParameters.parameters.find(p=>p.name==='Idempotency-Key').value,fixture.operationId);});

import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { verifyBillingWebhook, KerfineHttpError } from './index.mjs';
import { shopClient, shopInbox, submitApprovedOrder } from './integrations/shop.mjs';

const readJson = name => JSON.parse(readFileSync(new URL('./integrations/'+name,import.meta.url),'utf8'));
const shopOrder = readJson('shop-order.json');
const binding = {organizationId:'org_sample',connectionId:'con_shopA',branchId:'main',environment:'sandbox',applicationId:'shopA'};
const ctx = {...binding,grants:['billing:read','billing:prepare','billing:files'],currencies:['CZK'],maxLines:40,capabilities:['changes','pdf']};
const {applicationId,...scope} = binding;
const fakeSummary = {...scope,externalOrderId:'K-1007',revision:1,requestId:'req_1',version:1,currency:'CZK',
  documentState:'draft',paymentState:'unpaid',reconciliation:'matched',agreedGrossMinor:285000,
  invoicedMinor:0,appliedMinor:0,outstandingMinor:0,creditMinor:0,documents:[],payments:[],updatedAt:new Date().toISOString()};
const event = {...scope,requestId:'req_1',version:1,eventId:'event_1',sequence:1,
  eventType:'billing.draft_created',occurredAt:new Date().toISOString()};
const fakeClient = fetchImpl => shopClient({baseUrl:'https://example.invalid',apiKey:'ki_'+'a'.repeat(43),fetchImpl,binding});

test('Shop sends approved immutable snapshot after verified preflight and can recover by lookup, poll and read PDF',async()=>{
  const seen=[];
  const client=fakeClient(async(url,init)=>{
    seen.push([url,init]);
    if(url.endsWith('/context')) return Response.json(ctx);
    if(url.endsWith('/file')) return new Response('%PDF-test',{headers:{'content-type':'application/pdf'}});
    if(url.includes('/changes?')) return Response.json({events:[event],nextCursor:'final',hasMore:false});
    return Response.json(fakeSummary);
  });
  const snapshot=structuredClone(shopOrder);
  let link;
  const accepted=submitApprovedOrder(client,snapshot,'demo-order-k1007',async value=>{link=value;});
  snapshot.customer.name='changed';
  assert.deepEqual(await accepted,fakeSummary);
  assert.deepEqual(link,{connectionId:binding.connectionId,requestId:'req_1',externalOrderId:'K-1007',revision:1});
  assert.equal(seen[0][0],'https://example.invalid/api/v1/billing/context');
  assert.equal(seen[0][1].body,undefined);
  assert.equal(seen[1][1].headers['Idempotency-Key'],'demo-order-k1007');
  assert.deepEqual(JSON.parse(seen[1][1].body),shopOrder);
  assert.deepEqual(await client.lookupBillingRequest('K-1007',1),fakeSummary);
  assert.match(seen[2][0],/lookup\?externalOrderId=K-1007&revision=1$/);
  assert.deepEqual(await client.getBillingRequest('req_1'),fakeSummary);
  assert.equal((await client.listBillingChanges({cursor:'a+b/=',limit:1})).nextCursor,'final');
  assert.equal(new URL(seen[4][0]).searchParams.get('cursor'),'a+b/=');
  assert.equal(new TextDecoder().decode(await client.downloadBillingDocument('req_1','invoice-1')),'%PDF-test');
  assert.match(seen.at(-1)[0],/requests\/req_1\/documents\/invoice-1\/file$/);
  assert.ok(seen.every(([,init])=>init.redirect==='error' && init.cache==='no-store' && init.credentials==='omit'));
});

test('SDK blocks branch or grant changes, unknown PII, altered amounts, malformed ids and HTML responses',async()=>{
  for (const patch of [{connectionId:'other'},{branchId:'wrong'},{organizationId:'other'},
    {environment:'live'},{applicationId:'other'},{grants:['billing:read']}]) {
    const seen=[];
    const c=fakeClient(async(_,init)=>{seen.push(init);return Response.json({...ctx,...patch});});
    await assert.rejects(c.prepareBillingRequest(shopOrder,'test-key-1'));
    assert.equal(seen.length,1); assert.equal(seen[0].body,undefined);
  }
  let calls=0;
  const client=fakeClient(async()=>{calls++;return new Response('<html>PRIVATE</html>',{headers:{'content-type':'text/html'}});});
  for (const patch of [{vin:'secret'},{customer:{...shopOrder.customer,email:'secret'}},{agreedGrossMinor:3},
    {currency:'EUR'},{lines:Array(41).fill(shopOrder.lines[0])},{revision:0}])
    await assert.rejects(client.prepareBillingRequest({...shopOrder,...patch},'test-key-1'));
  await assert.rejects(client.prepareBillingRequest(shopOrder,undefined));
  await assert.rejects(client.getBillingRequest('../clients'));
  await assert.rejects(client.listBillingChanges({limit:101}));
  await assert.rejects(client.downloadBillingDocument('r1','../file'));
  assert.equal(calls,0);
  await assert.rejects(client.prepareBillingRequest(shopOrder,'test-key-1'),/Expected JSON/);
  assert.equal(calls,1);
});

test('RFC 9457 extraction preserves safe metadata and never retries automatically',async()=>{
  let calls=0;
  const client=fakeClient(async()=>{calls++;return Response.json({status:429,code:'RATE_LIMIT',traceId:'t1',retryable:true,
    title:'PRIVATE',detail:'PRIVATE'}, {status:429,headers:{'content-type':'application/problem+json','retry-after':'90'}});});
  await assert.rejects(client.getBillingContext(),e=>e instanceof KerfineHttpError && e.retryAfterMs===90000 &&
    e.retryable && e.code==='RATE_LIMIT' && e.traceId==='t1' && !JSON.stringify(e).includes('PRIVATE'));
  assert.equal(calls,1);
});

const secret='whsec_'+randomBytes(32).toString('base64');
function sign(e,ts=Math.floor(Date.now()/1000)) {
  const rawBody = Buffer.from(JSON.stringify(e));
  const signature=createHmac('sha256',Buffer.from(secret.slice(6),'base64')).update(e.eventId+'.'+ts+'.').update(rawBody).digest('base64');
  return {headers:{'webhook-id':e.eventId,'webhook-timestamp':String(ts),'webhook-signature':'v1,'+signature,
    'content-type':'application/json'},rawBody,secret,binding};
}

test('Webhook signature covers exact bytes, identity, version and freshness, including secret rotation',async()=>{
  const msg=sign(event);
  assert.deepEqual(await verifyBillingWebhook(msg),event);
  const rotate={...msg.headers,'webhook-signature':'v1,'+randomBytes(32).toString('base64')+' '+msg.headers['webhook-signature']};
  assert.deepEqual(await verifyBillingWebhook({...msg,headers:rotate}),event);
  for (const bad of [sign(event,Math.floor(Date.now()/1000)-301),sign(event,Math.floor(Date.now()/1000)+301),
    sign({...event,version:0}),sign({...event,customer:'PRIVATE'}),sign({...event,branchId:'other'}),
    {...msg,headers:{...msg.headers,'webhook-id':'other'}},{...msg,rawBody:Buffer.concat([msg.rawBody,Buffer.from(' ')])},
    {...msg,secret:'whsec_'+randomBytes(32).toString('base64')}]) await assert.rejects(verifyBillingWebhook(bad));
});

const invoice={documentId:'inv1',number:'TEST-1',kind:'invoice',state:'issued',effect:'charge',amountMinor:285000,
  issuedAt:fakeSummary.updatedAt,fileAvailable:true};
const payment={paymentId:'p1',amountMinor:100000,refundedMinor:0,method:'card',state:'confirmed',confirmedAt:fakeSummary.updatedAt};
const settled={...fakeSummary,version:2,documentState:'issued',paymentState:'paid',invoicedMinor:285000,appliedMinor:285000,
  documents:[invoice],payments:[payment,{...payment,paymentId:'p2',amountMinor:185000}]};
test('SDK rejects malformed documents, duplicate payments and inconsistent settlements',async()=>{
  for (const patch of [{documents:[{...invoice,amountMinor:1.5}]},{documents:[invoice,invoice]},
    {payments:[payment,payment]}, {payments:[{...payment,refundedMinor:150000}]},{payments:[]},{creditMinor:1}]) {
    const client=fakeClient(async()=>Response.json({...settled,...patch}));
    await assert.rejects(client.getBillingRequest('req_1'));
  }
});
test('Shop acknowledges only durable events, deduplicates replay, preserves final cursor and flags reversal after release',async()=>{
  const db=new DatabaseSync(':memory:');
  let summary=settled;
  const cursors=[];
  let page={events:[event],hasMore:false,nextCursor:'last'};
  const client=fakeClient(async url=>{
    if(url.endsWith('/context'))return Response.json(ctx);
    if(url.includes('/changes?')){cursors.push(new URL(url).searchParams.get('cursor'));return Response.json(page);}
    return Response.json(summary);
  });
  const inbox=shopInbox({db,client,binding,secret});
  const receive=async e=>{const msg=sign(e);return inbox.receive(new Request('https://shop.invalid/hook',{method:'POST',
    headers:msg.headers,body:msg.rawBody}));};
  assert.equal((await receive(event)).status,204);
  assert.equal((await receive(event)).status,204);
  assert.equal((await receive({...event,connectionId:'elsewhere'})).status,401);
  assert.equal(db.prepare('SELECT count(*) n FROM kerfine_inbox').get().n,1);
  assert.equal(await inbox.sync(),'last');
  const current=()=>db.prepare('SELECT * FROM kerfine_orders').get();
  assert.equal(current().paid,1);
  db.exec('UPDATE kerfine_orders SET released=1');
  page={events:[{...event,sequence:3,eventId:'event_3',version:3,eventType:'billing.payment_reversed'}],
    hasMore:false,nextCursor:'new'};
  await assert.rejects(inbox.sync(),/current KERFINE version/);
  summary={...summary,version:3,paymentState:'partial',appliedMinor:100000,outstandingMinor:185000,
    payments:[payment,{...settled.payments[1],state:'reversed'}]};
  assert.equal(await inbox.sync(),'new');
  assert.deepEqual(cursors,[null,'last','last']);
  assert.equal(current().balance,185000);assert.equal(current().review,1);assert.equal(current().released,1);
  await receive({...event,eventId:'event_2',sequence:2,version:2});
  summary=settled;
  await inbox.drain();
  assert.equal(current().balance,185000);
  db.close();
  assert.equal((await receive(event)).status,503);
});

test('n8n shop example remains manual, inactive and preflights the same synthetic snapshot',()=>{
  const workflow=readJson('n8n-shop-billing.json');
  assert.equal(workflow.active,false);assert.equal(workflow.nodes[0].type,'n8n-nodes-base.manualTrigger');
  const [,context,gate,post]=workflow.nodes;
  assert.equal(context.parameters.url,'https://example.invalid/api/v1/billing/context');
  assert.match(gate.parameters.jsCode,/sandbox/);
  assert.equal(post.parameters.url,'https://example.invalid/api/v1/billing/requests');
  assert.deepEqual(JSON.parse(post.parameters.jsonBody),shopOrder);
  for (const n of [context,post]) {
    assert.equal(n.credentials,undefined);assert.equal(n.retryOnFail,false);
    assert.equal(n.parameters.options.redirect.redirect.followRedirects,false);
  }
});

import { beginBillingAuthorization, completeBillingAuthorization } from './index.mjs';
test('OAuth keeps the verifier server-side and fails mismatched state, callback, replay fields and expiry before network',async()=>{
  const baseUrl='https://kerfine.invalid',clientId='shop',redirectUri='https://shop.invalid/cb';
  const {pending,authorizationUrl}=await beginBillingAuthorization({baseUrl,clientId,redirectUri,grants:['billing:read']});
  assert.ok(!authorizationUrl.includes(pending.verifier));
  assert.equal(new URL(authorizationUrl).searchParams.get('code_challenge_method'),'S256');
  let calls=0;
  const callbackUrl=redirectUri+'?code='+randomBytes(32).toString('base64url')+'&state='+pending.state;
  const options={pending,callbackUrl,clientSecret:randomBytes(32).toString('base64url'),fetchImpl:async()=>{calls++;return new Response();}};
  for (const patch of [{callbackUrl:callbackUrl+'x'},{callbackUrl:callbackUrl+'&state='+pending.state},
    {callbackUrl:callbackUrl.replace('shop.invalid','other.invalid')},{pending:{...pending,expiresAt:0}}])
    await assert.rejects(completeBillingAuthorization({...options,...patch}));
  assert.equal(calls,0);
});
