# Connect a shop or CRM to KERFINE

Use Node.js 22.13 or later. Run the commands from the repository root. Both examples import the [server SDK](../sdk/index.mjs) directly. No package installation is required.

## Try a complete order offline

```sh
node examples/demo.mjs
```

[The demo](demo.mjs) sends a fictional order to an in-memory transport. It ignores local configuration and never contacts a server. Two notebooks at 95.50 CZK each and 9 CZK for gift wrapping add up to 200 CZK, or 20,000 haléřů.

The first submission returns HTTP 201. Repeating the same snapshot with the same idempotency key returns HTTP 200 and the original request ID. The example then reads two simulated updates.

| Document | Payment | Outstanding CZK | Settled |
| --- | --- | ---: | --- |
| Draft | Unpaid | 0.00 | No |
| Issued invoice | Paid | 0.00 | Yes |
| Issued invoice | Reversed | 200.00 | No |

A draft has no amount invoiced yet. Always check the order, revision, request ID, issued invoice, matching totals and payment status before fulfillment. A reversal after shipment needs manual follow-up.

For your own integration, store the approved order snapshot and its unique operation key before submitting. If the reply is lost, look up the order and revision with `lookupBillingRequest` or replay the unchanged submission with its original key. Save the returned `requestId` and use `getBillingRequest` for fresh checks. Pause on conflicting data, HTTP 409 or unavailability. The partner prepares a draft. An authorized person handles issuance and payment in KERFINE.

## Check an approved server connection

[The connection check](check-connection.mjs) requires live partner access. Ask your KERFINE operator to enable the exact organization, app and branch, and issue a dedicated server credential with `billing:read`. Public access to the code does not grant hosted API access.

Set these variables in the trusted server environment. Verify the HTTPS origin with the operator separately. Never take it from an incoming order, URL parameter, email link or webhook. A malicious host can imitate a valid OpenAPI response.

| Variable | Expected value |
| --- | --- |
| `KERFINE_BASE_URL` | Verified HTTPS origin only, without an API path |
| `KERFINE_APPLICATION_ID` | Approved app identifier, for example `shop` |
| `KERFINE_ORGANIZATION_ID` | Expected organization UUID |
| `KERFINE_CONNECTION_ID` | Partner connection UUID returned when the key was issued |
| `KERFINE_BRANCH_ID` | Assigned branch identifier, for example `main` |
| `KERFINE_API_KEY` | Server key injected from your secret manager |

Keep the key out of browser code, command arguments, chat, logs and source control. The check does not load a local configuration file.

```sh
node examples/check-connection.mjs
```

1. The script calls `GET /api/v1/openapi` without credentials and checks for API version `1.3.0`, live billing and a context endpoint.
2. It sends the key solely to `GET /api/v1/billing/context` on the same origin. The SDK verifies that the response matches all four configured identifiers and the live environment.

Both requests reject redirects. The script requests no orders, invoices, payments or files. The service may update access counters and connection diagnostics. A successful response shows the currency, line limit and whether draft preparation is granted. With a read-only key, `connected` is true and `canPrepare` is false. This checks access only. It never submits an order.

If the command fails, it exits with status 1. Check the origin and live API version first, then key expiry (401), access or permissions (403) and all four identifiers. Wait on rate limits (429). Do not disable TLS verification.

## Run the offline tests

```sh
node --test examples/examples.test.mjs
```

These tests replace all network calls with synthetic responses. They also check that the client sends no credential when the first response fails validation.
