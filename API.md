# Connect a shop, CRM or booking system

**Partner API 1.3.0 · Node.js 22.13+ · Server to server**

Your application submits an approved order as a draft. The owner reviews the draft, issues the invoice and manages payments in KERFINE. Your application reads the current result. The six partner methods give no authority to issue invoices, move money or delete financial records.

[OpenAPI contract](docs/openapi.json) · [SDK](sdk/README.md) · [Runnable examples](examples/README.md) · [Free skills](skills/README.md) · [Security](SECURITY.md)

## 1. Try it without an account

Download and extract the repository. Run these commands from its root. No package installation is required.

```sh
node examples/demo.mjs
node --test examples/examples.test.mjs
```

The example submits one fictional order twice, receives one request ID and checks a payment followed by a reversal. All responses are simulated locally. The hostname in the downloadable OpenAPI file is a placeholder.

## 2. Request access for your application

Ask your organization owner and KERFINE operator to approve the application and branch. Agree on the trusted HTTPS origin through a separate channel. Obtain the expected organization, application, branch and connection IDs and a dedicated server key. Give each installation only the permissions it needs.

| Permission | What it allows |
| --- | --- |
| `billing:read` | Required for every call. Read this connection's context, requests and changes |
| `billing:prepare` | Additional permission to submit drafts |
| `billing:files` | Additional permission to download eligible PDFs |

Configure the [six server environment variables](examples/README.md#check-an-approved-server-connection) from the approved installation. Keep the key in a secret manager. Never accept the origin or connection details from checkout fields or incoming events. Use one credential per installation. Do not mix partner and legacy keys.

Run the following command only once you have approval to contact that server.

```sh
node examples/check-connection.mjs
```

It requests `GET /api/v1/openapi` without a key, checks version 1.3.0 and the `x-kerfine-billing` marker for `live`, then calls the context endpoint with your key. A successful response with `canPrepare: false` means you can read but cannot submit. Stop on any mismatch.

**MCP is a separate private, authenticated connection.** A partner key, the public examples and the downloadable skills do not provide MCP access or a public ChatGPT installation. The SDK's server-side OAuth helpers are for isolated sandbox installations only.

## 3. Choose the correct endpoint

For raw HTTP, prefix each route below with your verified origin and `/api/v1`. Send `Authorization: Bearer <server-key>` over HTTPS. Use JSON for the POST body and set `Content-Type: application/json`. The SDK adds the prefix and headers.

| HTTP request | SDK call | Result |
| --- | --- | --- |
| `GET /billing/context` | `getBillingContext()` | Installation, grants, currencies and limits |
| `POST /billing/requests` | `prepareBillingRequest(order, key)` | 201 for a new draft, 200 for a replay |
| `GET /billing/requests/lookup?externalOrderId=ORDER-101&revision=1` | `lookupBillingRequest('ORDER-101', 1)` | Recover the request after a lost reply |
| `GET /billing/requests/{requestId}` | `getBillingRequest(requestId)` | Current document, balance and payment evidence |
| `GET /billing/changes?limit=50` | `listBillingChanges({ cursor, limit: 50 })` | Ordered events and the next cursor |
| `GET /billing/requests/{requestId}/documents/{documentId}/file` | `downloadBillingDocument(requestId, documentId)` | Private PDF bytes |

Plan for up to 60 authenticated requests per minute per key. The SDK also requests the context before submitting a draft or downloading a PDF with a bound client. Include those calls in your polling and retry budget.

## 4. Map an approved order

| Source | Stable external reference | What to submit |
| --- | --- | --- |
| Shop | Order ID | Accepted product lines, shipping or other agreed charges |
| CRM | Approved quote ID | Final scope and prices confirmed by the customer |
| Booking | Completed appointment ID | Service performed and approved extras |

Use opaque IDs. Keep customer names, email addresses and phone numbers out of keys, URLs and logs. A revision is a positive integer. An edited order requires review before submitting a new revision. Never advance the revision just to recover from a timeout.

Prices are gross CZK amounts in integer haléřů. For example, 95.50 CZK is 9,550. Use 1–40 lines with unique line IDs, integer quantities from 1 to 100,000 and units `ks`, `hod` or `služba`. The positive approved total must exactly equal the sum of quantity times gross unit price. Use calendar dates in `YYYY-MM-DD` format with the due date on or after the service date. The owner checks tax treatment and issue date in KERFINE.

The following JavaScript blocks can be combined in a server module at the repository root. Importing the module sends nothing. The example creates an in-memory order object and leaves the decision to submit to your application.

```js
import { createKerfineClient, toMinor, verifyBillingWebhook } from './sdk/index.mjs';
import { checkConnection } from './examples/check-connection.mjs';
import { isSettled } from './examples/demo.mjs';

export async function connect(env) {
  const config = { ...env };
  await checkConnection(config);
  const scope = Object.freeze({
    organizationId: config.KERFINE_ORGANIZATION_ID,
    connectionId: config.KERFINE_CONNECTION_ID,
    branchId: config.KERFINE_BRANCH_ID,
    environment: 'live',
  });
  const client = createKerfineClient({
    baseUrl: config.KERFINE_BASE_URL,
    apiKey: config.KERFINE_API_KEY,
    binding: { ...scope, applicationId: config.KERFINE_APPLICATION_ID },
  });
  return { client, scope };
}

export function sampleOrder(scope) {
  return {
    ...scope, externalOrderId: 'ORDER-101', revision: 1, currency: 'CZK',
    customer: { name: 'Example customer', address: 'Example Street 1, Sample City' },
    serviceDate: '2026-03-02', requestedDueDate: '2026-03-16',
    agreedGrossMinor: toMinor('200.00'),
    lines: [
      { lineId: 'A', description: 'Notebook', quantity: 2, unit: 'ks', unitGrossMinor: toMinor('95.50') },
      { lineId: 'B', description: 'Gift wrap', quantity: 1, unit: 'služba', unitGrossMinor: toMinor('9.00') },
    ],
  };
}
```

Use the sample only for local development. For live orders, map the actual approved input to the same fields. The application ID belongs in the trusted client binding. The order body contains only the four scope fields shown above and the approved order data.

## 5. Submit once and recover safely

Before the first POST, generate a unique operation key such as `crypto.randomUUID()`. Persist it with the immutable order snapshot in a private queue keyed by installation, external order ID and revision. The SDK sends this value as `Idempotency-Key`. It must contain 8–100 ASCII letters, digits, underscores or hyphens.

```js
export async function submit(client, savedJob) {
  const { order, operationKey } = savedJob;
  const result = await client.prepareBillingRequest(order, operationKey);
  return { requestId: result.requestId, version: result.version };
}

export async function latest(client, savedJob) {
  const { order, requestId } = savedJob;
  const summary = requestId
    ? await client.getBillingRequest(requestId)
    : await client.lookupBillingRequest(order.externalOrderId, order.revision);
  return {
    summary,
    settled: Boolean(requestId) && isSettled(summary, order, requestId),
  };
}
```

Store the receipt before marking the queued job complete. If the reply was lost, `latest` uses lookup and deliberately leaves settlement unconfirmed. Verify the recovered order, revision, connection and agreed amount against the saved snapshot. If the original submission is uncertain, replay the identical snapshot with the same operation key to confirm it. Persist the confirmed request ID and read the latest status again.

**Before fulfillment**, require a fresh matching request, issued invoice, confirmed full payment, the approved amount and zero balance and credit. A draft can have zero outstanding. If the API is unavailable or the state is in conflict, pause fulfillment. Route later reversals or refunds to a person for follow-up.

For a PDF, authorize the person requesting the file in your application first. Select an issued document with `fileAvailable: true` from the latest matching summary. Pass its ID and the same request ID to `downloadBillingDocument`. Stream the returned bytes privately. Do not expose public links or reuse a cached file after access changes.

## 6. Stay synchronized

Start polling with no cursor. Keep one durable cursor per installation and environment. Process events by `sequence` and deduplicate by installation and `eventId`. In the following example, your `commitPage` callback must atomically save the events for processing and the next cursor. Run one polling worker at a time for each installation.

```js
export async function catchUp(client, cursor, commitPage) {
  for (;;) {
    const page = await client.listBillingChanges({ cursor, limit: 50 });
    await commitPage(page.events, page.nextCursor);
    cursor = page.nextCursor;
    if (!page.hasMore) return cursor;
  }
}
```

Save the final cursor even when the page is empty. Continue from it on the next poll. On a cursor conflict, reconcile saved orders individually and rebuild the cursor from available history.

### Optional signed webhooks

Ask the operator to enable your HTTPS receiver and provision a separate signing secret for that connection. Keep polling available to recover missed events. The receiver must accept only POST requests with JSON and cap the raw body at 8,192 bytes before buffering it. Preserve the exact bytes and the `webhook-id`, `webhook-timestamp` and `webhook-signature` headers.

```js
export async function receive(rawBody, headers, secret, trustedScope, enqueueOnce) {
  let event;
  try {
    event = await verifyBillingWebhook({ rawBody, headers, secret, binding: trustedScope });
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    await enqueueOnce(trustedScope, event);
  } catch {
    return new Response(null, { status: 503 });
  }
  return new Response(null, { status: 204 });
}
```

Provide the server's trusted scope and secret from its receiver configuration. The SDK checks signature, event ID, binding and timestamp within five minutes. Pass a `Uint8Array` or `ArrayBuffer`, never parsed and re-encoded JSON. Your `enqueueOnce` callback should commit a unique event or recognize an already committed duplicate before returning. Return HTTP 503 on a storage failure. Use the same deduplication store for webhooks and polling. Fetch current request state before acting on an event.

## 7. Handle errors without exposing data

| Status | Action |
| --- | --- |
| 400, 413, 422 | Check fields, size, dates, currency, quantities and totals before resubmitting |
| 401, 403 | Stop. Confirm the credential, expiry, grants, approved binding and hosting access |
| 404 | Verify the installation and identifiers. An inaccessible record can also produce this response |
| 409 | Reconcile the original operation or stale cursor before proceeding |
| 429 | Respect `Retry-After` and reduce polling frequency |
| Timeout or 5xx | Back off, reconcile uncertain writes and reuse the original key and snapshot |

The SDK exposes safe status metadata through `KerfineHttpError`. Keep only necessary diagnostics such as status, code and trace ID. See [security and credential rotation](SECURITY.md).
