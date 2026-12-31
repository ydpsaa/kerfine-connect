# KERFINE Connect

[Česky](https://ydpsaa.github.io/kerfine-connect/?lang=cs) · [English](https://ydpsaa.github.io/kerfine-connect/?lang=en) · [Українською](https://ydpsaa.github.io/kerfine-connect/?lang=uk) · [По-русски](https://ydpsaa.github.io/kerfine-connect/?lang=ru)

Connect a shop, booking system or CRM to KERFINE. Start with a free local tool, download an AI skill or run a complete example order on your computer. Everything in this repository is available under the [MIT license](LICENSE).

**[Open the guide and calculator](https://ydpsaa.github.io/kerfine-connect/) · [Download all files](https://github.com/ydpsaa/kerfine-connect/archive/refs/heads/main.zip) · [API guide](API.md) · [OpenAPI](docs/openapi.json)**

## Choose a starting point

| I want to… | Start here | Access |
| --- | --- | --- |
| Calculate work and prepare a file for an invoice draft | [Work calculator](https://ydpsaa.github.io/kerfine-connect/#tools) or open `docs/index.html` after unzipping | Free, no sign-in |
| Check a total or split costs with an AI assistant | [Three portable skills](skills/README.md) | Free, usable locally |
| Try an order, a repeated submission, payment and reversal | [Shop demo](examples/README.md) | Free, no key or network |
| Build my own integration | [JavaScript SDK](sdk/README.md) and [API 1.3.0 reference](API.md) | Free code, live service requires separate approval |
| Review the setup for an authorized server | [Connection check](examples/check-connection.mjs) | Scoped partner credentials |

## Try a sample order

Download the ZIP, extract it, then run these commands in the extracted directory with Node.js 22.13 or newer. No dependency installation is needed.

```sh
node examples/demo.mjs
npm test
```

The example totals two items at 95.50 CZK plus 9 CZK for wrapping. It uses simulated responses to show how a single 200 CZK order moves from a draft to paid and then back to outstanding after reversal. No customer data leaves the machine.

## Use a skill

Each skill has an instruction file, a sample input and a script. Extract the ZIP and use the folder with a compatible assistant or follow the [manual steps](skills/README.md) without an assistant.

| Skill | Example | Download |
| --- | --- | --- |
| [Check order](skills/kerfine-order-check/SKILL.md) | Compare line totals with the agreed amount in CZK | [ZIP](https://ydpsaa.github.io/kerfine-connect/downloads/kerfine-order-check.zip) |
| [Work brief](skills/kerfine-work-brief/SKILL.md) | Turn minutes and an hourly rate into a portable work file | [ZIP](https://ydpsaa.github.io/kerfine-connect/downloads/kerfine-work-brief.zip) |
| [Split amount](skills/kerfine-split/SKILL.md) | Divide costs by weight, preserving every minor unit | [ZIP](https://ydpsaa.github.io/kerfine-connect/downloads/kerfine-split.zip) |

## What requires approval?

An authorized organization can use a server key to prepare drafts and reconcile its own orders. The owner reviews the draft and controls issue and payment inside KERFINE. Access depends on the operator enabling the specific app and branch. Downloading this kit does not activate a production account, an MCP connection or a hosted subscription.

For [public setup questions](https://github.com/ydpsaa/kerfine-connect/issues/new?template=integration.md), use a fictional example. Never post credentials, names, invoices or real account identifiers. Arrange actual onboarding privately with your KERFINE operator.

[Security and privacy](SECURITY.md) · [Example workflows](sdk/integrations/README.md) · [Skill checksums](docs/downloads/SHA256SUMS)
