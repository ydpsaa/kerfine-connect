# Using KERFINE Connect safely

The calculators and skill scripts can run locally without a service account. They do not send your inputs to KERFINE. Any data you enter in a hosted AI assistant is subject to that assistant's data handling. Use fictional examples when exploring. Work files may contain client and service details.

Use the hosted API only after the organization and operator approve an application and branch. Obtain the origin through a trusted channel. Keep the token and webhook secret in a server secret manager. Never enter them into this site, a browser app, an issue, a prompt, or exported automation JSON.

If a key is exposed, stop the integration, revoke the credential through the authorized operator, replace it and review use. Do not rely on deleting a public post. Preserve order IDs and idempotency keys privately to reconcile unfinished work. Avoid including raw requests, customer details or PDFs in logs.

Report sensitive concerns privately to your existing KERFINE operator. Public issues are only for questions with fictional data. This repository does not run a billing service or grant access to one.
