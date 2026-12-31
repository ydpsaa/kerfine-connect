# Three free KERFINE skills

A skill here is a folder with a readable `SKILL.md`, a sample input and an offline Node.js script. Each can be used independently. Inspect the files before running them.

1. Extract the selected ZIP. Keep its folder structure.
2. If your assistant supports folder-based skills, add the folder containing `SKILL.md` through its skill manager. For a text-only assistant, open the file and use its instructions with fictional data. Run the calculation locally to verify the result.
3. Try one of the prompts below. Never provide a token, private invoice or customer information to a public demo.

| Skill | Try asking |
| --- | --- |
| [Work brief](kerfine-work-brief/SKILL.md) | Prepare a work brief for Demo Studio, product photography, 95 minutes at 650 CZK per hour. |
| [Check order](kerfine-order-check/SKILL.md) | Compare two hours at 925 CZK and one kit at 1,000 CZK against a quote of 2,850 CZK. |
| [Split amount](kerfine-split/SKILL.md) | Divide 1,000 CZK equally between three people. Show the rounding. |

## Run without an assistant

Open a terminal in any extracted skill folder. Use Node.js 22.13 or newer.

```sh
node scripts/run.mjs < example.json
node --test scripts/run.test.mjs
```

These shell examples use POSIX input redirection. In PowerShell, use `Get-Content -Raw example.json | node scripts/run.mjs` instead. For a work brief, save the successful JSON result in UTF-8 as `work.kerfine.json` and review it before importing. The local script never creates an invoice or contacts an API.

Amounts in JSON are integers in the smallest currency unit. For example, 650 CZK is 65000. The work example returns 102917, or 1,029.17 CZK. Equal thirds of 1,000 CZK are 333.34, 333.33 and 333.33 CZK. The first participant gets the first tied rounding unit.

A skill is independent of the hosted MCP connector. Using one does not authorize an assistant to read or change records.

## Rebuild the downloads

From the repository root, run `python3 scripts/pack.py` with Python 3.9 or newer. The script packages the five listed files for each skill, compares the ZIP contents with the source files and regenerates `docs/downloads/SHA256SUMS`. Run `npm test` before publishing changes.
