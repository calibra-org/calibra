# packages/invoicing

`@raayti/invoicing`: the money model of sales invoices (فاکتور / پیش‌فاکتور). The API is authoritative (every write recomputes and stores the cached columns, and the order is built from the stored result); the admin editor runs the same code for its live totals with no round trip per keystroke. `apps/web` never imports it: the pay page shows the API's numbers. Design: [`docs/invoices.md`](../../docs/invoices.md) §3 (money), §8.4 (QR).

- Built to `dist/` with tsdown like `@raayti/links` (the API runs compiled JS); `turbo`'s `^build` builds it first.
- **Pure:** integer math on `bigint`, no React, no DOM, no Node-only APIs, no copy (each app owns its strings).
- **One runtime dependency, `uqr`,** imported only by the `@raayti/invoicing/qr` subpath. Never import `uqr` from the root entry.

## What is in it

| File | What |
| --- | --- |
| `limits.ts` | `INVOICE_STEP` (10 Rial), `QUANTITY_SCALE` (milli-units), `BASIS_POINTS`, `INVOICE_LIMITS` (every bound; the API's validators and CHECKs mirror them) |
| `types.ts` | `InvoiceInput` / `InvoiceLineInput` (camelCase), `InvoiceComputation`, `InvoiceIssue` and its codes |
| `checks.ts` | shape and range checks (safe integers, bounds, the 10-Rial grid, whole product quantities, text lengths in code points) |
| `compute.ts` | `computeInvoice` (throws `InvoiceInputError`), `tryComputeInvoice`, `wholeTomanPrice` (a catalog price as a default unit price), and the two primitives `roundToStep` (half to even on the grid) and `allocate` (largest remainder) |
| `validate.ts` | `validateInvoiceInput(input, { purpose })`: `save` (a draft may be empty or zero) or `send` (adds `_EMPTY`, `_TOTAL_ZERO`) |
| `quantity.ts` | `formatQuantity(milli, locale)` (exact, locale digits), `parseQuantity(text)` (Persian / Arabic digits, «٫» «.» «/») |
| `words.ts` | `numberToPersianWords` (formal style: «یکصد», «یک هزار», scales to «تریلیون») |
| `qr.ts` | `encodeQr`, `qrSvg` (the `./qr` subpath) |

## Rules that must not drift

- Order of operations (design §3.2): base → line discount → net → document discount allocated pro rata by net (largest remainder in 10-Rial units; ties to the larger net, then the lower position) → tax per line (added, or extracted when prices include tax) → shipping (never taxed).
- Every amount is a multiple of `INVOICE_STEP`, never negative, and a safe integer. `computeInvoice` asserts the invariants after every run; a failure there is a bug here, not bad input.
- A change to the math changes stored totals and order mappings: update the design doc's worked example (§3.3) and the fixed cases in `compute.test.ts` together.

## Tests

`pnpm --filter @raayti/invoicing test`. `properties.test.ts` runs 5,000 seeded random documents against every invariant (fixed seed: a failure names its document index and reproduces). No property-testing dependency; the PRNG is in the test.
