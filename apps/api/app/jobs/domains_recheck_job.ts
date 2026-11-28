import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

import { DomainProbeService } from "#services/platform/domain_probe_service";

/**
 * Scheduled daily (`domains-recheck`, 03:00 Tehran — see `start/schedules.ts`): re-probes DNS + TLS
 * for every custom domain via {@link DomainProbeService} (concurrency 4) under a 15-minute lock, so
 * expiring or broken certificates surface on the console without anyone clicking Recheck.
 */
export default class DomainsRecheckJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "15m" };

    async execute() {
        const [acquired, summary] = await lock
            .createLock("domains-recheck", "15m")
            .runImmediately(() => new DomainProbeService().recheckAll());
        if (!acquired) {
            logger.info("domains-recheck: another run holds the lock, skipping");
            return;
        }
        logger.info({ probed: summary.probed, failed: summary.failed }, "domains-recheck: done");
    }
}
