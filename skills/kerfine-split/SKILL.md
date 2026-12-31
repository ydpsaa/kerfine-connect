---
name: kerfine-split
description: Split a shared CZK or EUR amount by equal or weighted shares, preserve every haléř or cent, and explain which positions receive rounding adjustments.
license: MIT
compatibility: Node.js 22.13 or later. No packages, network access or account required.
---

# Split a shared cost

Reply in the user's language. Calculate locally and present a proposed allocation. Never transfer funds, record payments or request credentials.

## Establish the amounts

Use [example.json](example.json) as the exact input shape. Ask for the total, one currency and the allocation rule if any are missing.

- Use `CZK` or `EUR` for `currency`. Convert the original decimal amount exactly into `totalMinor`, an integer from 0 to 10000000000 in haléře or cents. Clarify inputs with more than two decimal places.
- Provide 1–50 integer `weights` between 0 and 1000000. At least one must be positive. Use one weight of 1 per equal share. For a 60/40 agreement, use `[60,40]`.
- Preserve the user's participant order when assigning weights. Keep names outside the JSON. If the order could change a tie and no order was given, state which order you use.

## Calculate and explain

Run the commands from this skill folder. For user data, pass a JSON object on standard input. Avoid interpolating user text into shell commands.

```sh
node scripts/run.mjs < example.json
node --test scripts/run.test.mjs
```

Each share starts at its exact proportion rounded down. Remaining units go to the largest fractional remainders, with ties resolved in input order. A zero weight receives zero. The output lists `sharesMinor` in original order and `extraUnitPositions` starting at position 1.

In the example, splitting 1000 Kč equally gives 333.34 Kč, 333.33 Kč and 333.33 Kč. The first share receives the extra haléř. Show the allocation with two decimal places, identify any adjustments and confirm that the shares add up to the original total. Exit 1 means invalid input. Explain the issue and ask for the missing or corrected value.
