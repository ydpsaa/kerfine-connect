# KERFINE Kit 0.2.0

Copy this directory into your project. The entry point is `index.mjs`, with types in `index.d.mts`. No dependency installation is needed. The package is marked private to avoid accidental registry uploads. Its source is shared under [MIT](LICENSE).

## Arithmetic

```js
import { toMinor, splitMinor, timeMinor, parseWorkBrief } from './sdk/index.mjs';

splitMinor(toMinor('1000'), [1, 1, 1]); // [33334, 33333, 33333]
timeMinor(95, toMinor('650'));          // 102917
const brief = parseWorkBrief({
  format: 'kerfine.work.v1', client: 'Demo Studio',
  description: 'Product photography', currency: 'CZK',
  minutes: 95, hourlyMinor: 65000
});
```

Use whole minutes and nonnegative amounts in currencies with two decimal places. The helpers use integer minor units, half-up rounding for the full time charge and largest remainders for a split. They do not determine taxes.

## Server client

Use [the partner API guide](../API.md) and [examples](../examples/README.md). The partner API supports scoped requests, status, changes and authorized file retrieval. Server-side OAuth helpers are for isolated sandbox installations only. Keep the pending transaction and client secret on the server. Legacy customer, invoice, document and sync methods require their own credential family. A partner key cannot use them.

Run `node --test sdk/kit.test.mjs` from the repository root with Node.js 22.13+. The SQLite examples use a temporary in-memory database.
