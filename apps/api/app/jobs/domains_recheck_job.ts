import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

import { DomainProbeService } from "#services/platform/domain_probe_service";
import { HealthScoreService } from "#services/platform/health_score_service";

/**
 * Scheduled daily (`domains-recheck`, 03:00 Tehran — see `start/schedules.ts`): re-probes DNS + TLS
 * for every custom domain via {@link DomainProbeService} (concurrency 4) under a 15-minute lock, so
 * expiring or broken certificates surface on the console without anyone clicking Recheck, then
 * recomputes the health of every shop it probed. `domains-waiting` runs it every ten minutes for the
 * domains a shop has just added, so one connects without anyone pressing "check again".
 */
export default class DomainsRecheckJob extends Job<{ waitingOnly?: boolean }> {
    static options = { queue: "default", maxRetries: 1, timeout: "15m" };

    async execute() {
        const waitingOnly = this.payload.waitingOnly === true;
        const name = waitingOnly ? "domains-waiting" : "domains-recheck";
        const [acquired, summary] = await lock.createLock(name, "15m").runImmediately(async () => {
            const result = await new DomainProbeService().recheckAll(new Date(), { waitingOnly });
            const health = new HealthScoreService();
            for (const tenantId of result.tenantIds) await health.recompute(tenantId);
            return result;
        });
        if (!acquired) {
            logger.info(`${name}: another run holds the lock, skipping`);
            return;
        }
        logger.info({ probed: summary.probed, failed: summary.failed }, `${name}: done`);
    }
}
