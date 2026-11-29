import { args, BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Real-network round trip against a PSP's public sandbox, through the production provider
 * classes: request → hosted page (driven headlessly for ZarinPal and Zibal) → callback parse →
 * verify → verify again → inquiry, optionally `--refund` (ZarinPal `reverse.json`). Prints every
 * raw request/response so the results can be recorded in `docs/payments/psp-sandbox-results.md`.
 *
 * Never run in CI: it needs internet access to the PSP hosts. The Japa twin
 * (`tests/unit/payments/psp_sandbox_live.spec.ts`) only runs with `PSP_SANDBOX_LIVE=1`.
 *
 * Exit codes: `0` passed, `1` our mapping disagreed with the PSP, `2` blocked (unreachable,
 * no public sandbox key, or a page that needs a human).
 */
export default class PaymentsSandboxCheck extends BaseCommand {
    static commandName = "payments:sandbox-check";
    static description = "Round-trip a PSP sandbox (request → pay → verify → inquiry) and print the raw responses";

    static options: CommandOptions = {
        startApp: true,
    };

    @args.string({ description: "PSP code: zarinpal | zibal | payir | idpay | nextpay" })
    declare code: string;

    @flags.number({ description: "Amount in the provider unit (default 15000 rial / 1500 toman)" })
    declare amount: number;

    @flags.string({ description: "rial | toman (ZarinPal / NextPay only)" })
    declare unit: string;

    @flags.string({ description: "success (default) | cancel" })
    declare outcome: string;

    @flags.boolean({ description: "Refund after a successful verify (ZarinPal: reverse.json)" })
    declare refund: boolean;

    @flags.string({ description: "Merchant API key for PSPs without a public sandbox key (IDPay, NextPay — real money)" })
    declare apiKey: string;

    @flags.boolean({ description: "Print the report as JSON" })
    declare json: boolean;

    async run() {
        const { SANDBOX_CHECK_CODES, runSandboxCheck } = await import("#services/payments/sandbox_check");
        const code = SANDBOX_CHECK_CODES.find((candidate) => candidate === this.code);
        if (!code) {
            this.logger.error(`Unknown PSP "${this.code}". Expected one of: ${SANDBOX_CHECK_CODES.join(", ")}`);
            this.exitCode = 2;
            return;
        }
        const report = await runSandboxCheck({
            code,
            amount: Number.isFinite(this.amount) && this.amount > 0 ? this.amount : undefined,
            amountUnit: this.unit === "toman" ? "toman" : this.unit === "rial" ? "rial" : undefined,
            outcome: this.outcome === "cancel" ? "cancel" : "success",
            refund: Boolean(this.refund),
            apiKey: this.apiKey || undefined,
        });

        if (this.json) {
            this.logger.log(JSON.stringify(report, null, 2));
        } else {
            for (const exchange of report.exchanges) {
                this.logger.log(this.colors.dim(`── ${exchange.step}: ${exchange.method} ${exchange.url}`));
                if (exchange.request !== undefined) this.logger.log(`   → ${JSON.stringify(exchange.request)}`);
                const status = exchange.status === undefined ? "" : `HTTP ${exchange.status} `;
                const location = exchange.location ? `Location: ${exchange.location} ` : "";
                const body =
                    exchange.error ??
                    (typeof exchange.response === "string" ? exchange.response : JSON.stringify(exchange.response ?? ""));
                this.logger.log(`   ← ${status}${location}${body}`);
            }
            for (const step of report.steps) {
                this.logger.log(`${step.ok ? this.colors.green("✓") : this.colors.red("✗")} ${step.step}: ${step.detail}`);
            }
            this.logger.log(`${code}: ${report.outcome.toUpperCase()}`);
        }
        this.exitCode = report.outcome === "passed" ? 0 : report.outcome === "failed" ? 1 : 2;
    }
}
