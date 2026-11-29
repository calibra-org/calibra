import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

import { tenantRequestStats } from "#services/platform/tenant_request_stats";

/**
 * API-process only (`environment: ["web"]` in `adonisrc.ts`): drain the in-process per-tenant
 * request counters into `tenant_usage_daily` every minute, plus a final flush on shutdown, and write
 * finished 5-minute traffic windows into `tenant_usage_samples` (a no-op on the other minutes).
 * Both writes are additive, so each replica flushing its own slice is safe. Never runs under tests —
 * specs call `tenantRequestStats.flush()` directly.
 */
const FLUSH_INTERVAL_MS = 60_000;

if (!app.inTest) {
    const flush = async (closeCurrent = false) => {
        await tenantRequestStats.flush().catch((err) => logger.warn({ err }, "tenant-stats: flush failed, retrying next tick"));
        await tenantRequestStats
            .flushTraffic(Date.now(), closeCurrent)
            .catch((err) => logger.warn({ err }, "tenant-stats: traffic flush failed, retrying next tick"));
    };
    const timer = setInterval(() => void flush(), FLUSH_INTERVAL_MS);
    timer.unref();
    app.terminating(async () => {
        clearInterval(timer);
        await flush(true);
    });
}
