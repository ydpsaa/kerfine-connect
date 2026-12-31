# Workflow templates

These optional templates are inactive, have manual triggers and point to a reserved placeholder host. No credentials are embedded. Inspect imported nodes and keep workflows disabled until you have a separate, approved sandbox. Configure authentication through the automation tool's credential store. Avoid logging customer data or exporting secrets.

- [Shop workflow](n8n-shop-billing.json) uses the [sample order](shop-order.json), reads the partner context and prepares a sandbox draft. Use a matching sandbox binding with `billing:read` and `billing:prepare`.
- [Legacy workflow](n8n-order-to-draft.json) uses the [legacy sample](order-example.json) and a separate legacy `drafts:write` credential. This route uses a different payload and amount format.
- [Shop adapter](shop.mjs) illustrates a local sandbox inbox and order submission. The demo inbox and database are for development. Use durable storage for a real deployment.

Do not point these fixtures at production. For the offline path, use `node examples/demo.mjs` from the repository root instead. Confirm support for the required nodes in your own automation runtime.

For the shop workflow, replace both placeholder URLs with the approved sandbox origin and the corresponding paths. Use the same sandbox credential for both requests. Verify that the application, organization, connection and branch in the validation step and the POST match the approved installation. For each new order, set a distinct external order ID and operation key. Keep the key and immutable payload unchanged for retries.

The legacy template sends a POST directly. It has no automatic environment check. Confirm a sandbox endpoint and a separate, restricted sandbox key before starting it. Both templates disable execution data retention in their settings. Review instance logs and your own runtime settings as well.
