import { test } from "@japa/runner";

import { runSandboxCheck } from "#services/payments/sandbox_check";

/**
 * Real-network round trips against the public PSP sandboxes. Skipped unless
 * `PSP_SANDBOX_LIVE=1` — CI has no route to these hosts. Run locally with:
 *
 *   PSP_SANDBOX_LIVE=1 pnpm --filter @calibra/api test --files tests/unit/payments/psp_sandbox_live.spec.ts
 */
const live = process.env.PSP_SANDBOX_LIVE === "1";

test.group("PSP sandboxes (live network, PSP_SANDBOX_LIVE=1)", () => {
    test("{code} {outcome}")
        .with([
            { code: "zarinpal" as const, outcome: "success" as const, refund: true },
            { code: "zarinpal" as const, outcome: "cancel" as const, refund: false },
            { code: "zibal" as const, outcome: "success" as const, refund: false },
            { code: "zibal" as const, outcome: "cancel" as const, refund: false },
        ])
        .skip(!live, "set PSP_SANDBOX_LIVE=1 to hit the real sandboxes")
        .timeout(90_000)
        .run(async ({ assert }, row) => {
            const report = await runSandboxCheck(row);
            assert.equal(report.outcome, "passed", JSON.stringify(report.steps, null, 2));
        });
});
