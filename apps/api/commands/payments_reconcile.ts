import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Recover stranded payments: `awaiting_callback` attempts on `pending` orders older than the
 * window (default 15 minutes) — the PSP callback never arrived (shopper closed the tab, bank
 * timeout, network). For each one the engine asks the PSP directly
 * (`PaymentService.reconcileAttempt`): inquiry first where the provider supports it, then verify.
 * Paid → the order is finalised exactly as a callback would (processing, stock kept); not paid /
 * expired → attempt + order failed (stock released); still settling → left for the next run.
 *
 * `--dry-run` only lists what is stranded (no PSP calls, no metrics, no Sentry).
 *
 * **Runs per-tenant** via {@link forEachTenant} (fail-closed runtime role + GUC). The
 * `calibra_payment_stranded_orders` gauge is refreshed per gateway code with whatever is still
 * stranded after remediation, so an alert on `> 0` clears on its own once reconcile catches up.
 *
 * Schedule via the host cron every 5 minutes.
 */
export default class PaymentsReconcile extends BaseCommand {
    static commandName = "payments:reconcile";
    static description = "Verify stranded pending payments against the PSP and finalise or fail them";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Limit to a single gateway code (mock, zarinpal, ...). Defaults to all." })
    declare gateway: string;

    @flags.number({ description: "Minutes past `attempts.initiated_at` before an attempt counts as stranded (default 15)." })
    declare window: number;

    @flags.number({
        description: "Minutes after which a payment the PSP still reports 'in bank' is treated as abandoned (default 15).",
    })
    declare expiry: number;

    @flags.number({ description: "Only this tenant id." })
    declare tenant: number;

    @flags.boolean({ description: "List stranded orders without calling the PSP, updating metrics, or capturing to Sentry." })
    declare dryRun: boolean;

    /**
     * Wraps the reconcile so a real (non dry-run) pass is recorded for the console's
     * Infrastructure → scheduler panel (`cron.run` sample: duration + success).
     */
    async run() {
        const startedAt = Date.now();
        const { recordCronRun } = await import("#services/infrastructure/samples");
        try {
            await this.reconcile();
            if (!this.dryRun) await recordCronRun("payments-reconcile", startedAt, true);
        } catch (error) {
            if (!this.dryRun) await recordCronRun("payments-reconcile", startedAt, false);
            throw error;
        }
    }

    private async reconcile() {
        const windowMinutes = Number.isFinite(this.window) && this.window >= 0 ? this.window : 15;
        const expiryMinutes = Number.isFinite(this.expiry) && this.expiry >= 0 ? this.expiry : 15;

        const Sentry = await import("@sentry/node");
        const { recordStrandedOrders } = await import("#services/metrics/domain_metrics");
        const { currentTrx } = await import("#services/tenant_context");
        const { forEachTenant } = await import("#services/tenant_runner");
        const { paymentService } = await import("#services/payment_service");

        const cutoff = new Date(Date.now() - windowMinutes * 60 * 1000).toISOString();
        const stillStranded = new Map<string, number>();
        const knownGateways = new Set<string>();
        const totals = { stranded: 0, verified: 0, failed: 0, pending: 0, skipped: 0 };

        await forEachTenant(async (tenantId) => {
            const builder = currentTrx()
                .from("payment_attempts as pa")
                .innerJoin("orders as o", "o.id", "pa.order_id")
                .innerJoin("payment_gateways as g", "g.id", "pa.gateway_id")
                .where("pa.status", "awaiting_callback")
                .where("o.status", "pending")
                .whereNull("o.deleted_at")
                .where("pa.initiated_at", "<", cutoff)
                .orderBy("pa.id", "asc")
                .select(
                    "pa.id as attempt_id",
                    "pa.gateway_authority",
                    "pa.initiated_at",
                    "o.id as order_id",
                    "o.order_key",
                    "g.code as gateway_code",
                );
            if (this.gateway) builder.where("g.code", this.gateway);

            const rows = (await builder) as Array<{
                attempt_id: string | number;
                gateway_authority: string | null;
                initiated_at: Date | string;
                order_id: string | number;
                order_key: string | null;
                gateway_code: string;
            }>;

            const gateways = (await currentTrx().from("payment_gateways").select("code")) as Array<{ code: string }>;
            for (const g of gateways) knownGateways.add(g.code);

            for (const row of rows) {
                totals.stranded += 1;
                const label =
                    `stranded order=${row.order_id} tenant=${tenantId} order_key=${row.order_key ?? "-"} attempt=${row.attempt_id} ` +
                    `gateway=${row.gateway_code} authority=${row.gateway_authority ?? "-"} initiated_at=${String(row.initiated_at)}`;
                if (this.dryRun) {
                    this.logger.warning(label);
                    continue;
                }
                let outcome: "verified" | "failed" | "pending" | "skipped";
                try {
                    outcome = await paymentService.reconcileAttempt(Number(row.attempt_id), { expiryMinutes });
                } catch (error) {
                    outcome = "pending";
                    this.logger.error(`${label} reconcile_error=${(error as Error).message}`);
                }
                totals[outcome] += 1;
                if (outcome === "pending" || outcome === "skipped") {
                    stillStranded.set(row.gateway_code, (stillStranded.get(row.gateway_code) ?? 0) + 1);
                }
                this.logger.info(`${label} → ${outcome}`);
            }
        }, this.tenant);

        if (totals.stranded === 0) {
            this.logger.info(`No stranded orders past ${windowMinutes}min window.`);
        }
        if (this.dryRun) {
            this.logger.info(`dry-run: ${totals.stranded} stranded order(s) detected. PSP calls, metrics + Sentry skipped.`);
            return;
        }

        for (const code of knownGateways) {
            recordStrandedOrders(code, stillStranded.get(code) ?? 0);
        }

        if (totals.stranded > 0) {
            this.logger.info(
                `reconcile complete: stranded=${totals.stranded} verified=${totals.verified} failed=${totals.failed} ` +
                    `pending=${totals.pending} skipped=${totals.skipped}`,
            );
        }
        const unresolved = totals.pending + totals.skipped;
        if (unresolved > 0) {
            Sentry.captureMessage("payments_stranded_orders_detected", {
                level: "warning",
                tags: { window_minutes: String(windowMinutes), total: String(unresolved) },
                extra: { by_gateway: Object.fromEntries(stillStranded), totals },
            });
        }
    }
}
