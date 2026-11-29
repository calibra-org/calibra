import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/** Most distinct products one sweep re-checks per shop (the rest wait for the next hour). */
const PRODUCTS_PER_TENANT = 500;

/**
 * Hourly safety net for product alerts (`product-alerts-sweep`, see `start/schedules.ts`): for every
 * shop, re-evaluates the products that still have active alerts. Catches what no write path
 * announces — a scheduled sale window opening on its own (price drop with no edit) — and anything a
 * lost evaluation job missed. Fulfilment is idempotent, so overlapping with a write-triggered job is
 * harmless.
 */
export default class ProductAlertsSweepJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "10m" };

    async execute() {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { evaluateProductAlerts } = await import("#services/product_alerts");
        const { default: ProductAlert } = await import("#models/product_alert");
        await lock.createLock("product-alerts-sweep", "15m").runImmediately(async () => {
            await forEachTenant(async () => {
                const rows = await ProductAlert.query()
                    .where("status", "active")
                    .distinct("product_id")
                    .limit(PRODUCTS_PER_TENANT);
                const ids = rows.map((row) => Number(row.productId));
                if (ids.length > 0) await evaluateProductAlerts(ids);
            });
        });
    }
}
