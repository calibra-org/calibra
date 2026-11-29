# Payment adapters

This directory holds the engine-facing `PaymentAdapter` contract ([`base_redirect_gateway.ts`](./base_redirect_gateway.ts)) and the two **offline** gateways that implement it directly:

- [`cod_gateway.ts`](./cod_gateway.ts) — cash on delivery.
- [`bank_transfer_gateway.ts`](./bank_transfer_gateway.ts) — IBAN instructions stamped on the attempt.

Redirect PSPs do **not** live here. They implement the much smaller `PspProvider` contract under [`../payments/providers/`](../payments/providers/) and are wrapped by the generic `RedirectPspAdapter` engine. See "Payments: provider contract, engine, mock PSP" in [`apps/api/AGENTS.md`](../../../AGENTS.md) for the step-by-step guide to adding one, the mock PSP, and the `payments:simulate` command.

Adapters never touch `db`, `Sentry`, `emitter` or `cache`; every side effect (attempt rows, order transitions, ledger, metrics) belongs to `PaymentService`.
