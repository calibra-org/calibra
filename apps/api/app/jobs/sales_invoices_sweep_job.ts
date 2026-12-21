import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Every 5 minutes (`sales-invoices-sweep`), under a lock: the halfway payment reminder of sales
 * invoices, and the repair of a paid document its listener missed (`#services/sales_invoices/sweep`).
 */
export default class SalesInvoicesSweepJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "4m" };

    async execute() {
        const { sweepSalesInvoices } = await import("#services/sales_invoices/sweep");
        const [acquired, result] = await lock.createLock("sales-invoices-sweep", "4m").runImmediately(() => sweepSalesInvoices());
        if (!acquired) return;
        logger.info({ result }, "sales-invoices-sweep done");
    }
}
