import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

import { runAiSweep } from "#services/oauth/sweep";

/**
 * Scheduled hourly (`ai-sweep`, :15, see `start/schedules.ts`; `docs/mcp.md` §3.6): expires idle grants
 * and expired personal tokens, revokes the grants of blocked clients, expires plans past their
 * deadline (and fails `applying` ones past `applying_expires_at`), deletes used or expired
 * authorization requests and codes older than 24 h, purges access tokens expired over 7 days and
 * rotated refresh tokens over 30 days, deletes DCR clients with no grant after 24 h and idempotency
 * keys over 24 h.
 */
export default class AiSweepJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "5m" };

    async execute() {
        logger.info({ result: await runAiSweep() }, "ai_sweep_done");
    }
}
