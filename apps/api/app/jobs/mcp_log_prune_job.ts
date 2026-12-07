import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

/**
 * Scheduled daily (`mcp-log-prune`, 03:40, see `start/schedules.ts`; `docs/mcp.md` §3.6): deletes
 * `mcp_request_log` rows over 90 days, `ai_budget_usage` and `ai_price_baselines` over 35 days, and
 * `oauth_security_events` over 180 days.
 *
 * Stub (WP-1 contracts): a no-op until WP-2 fills it, so the schedule can be registered now.
 */
export default class McpLogPruneJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "10m" };

    async execute() {
        logger.debug("mcp-log-prune: not implemented yet");
    }
}
