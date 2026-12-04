import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

/**
 * `recs-dispatch` (03:30 Tehran, `start/schedules.ts`): enqueues one delayed `RecsStatsJob` per
 * active shop, each at its fixed offset `hash(tenant) % 180` minutes into the night, so the work
 * spreads over 03:30–06:30 and stays clear of the 02:15 backup (`docs/recommendations-reference.md`, D22).
 * Rides the `recs` queue, like the jobs it enqueues: only the `recs-worker` container consumes it.
 */
export default class RecsDispatchJob extends Job<Record<string, never>> {
    static options = { queue: "recs", maxRetries: 1, timeout: "1m" };

    async execute() {
        const { dispatchNightlyRecs } = await import("#services/recs/runner");
        const count = await dispatchNightlyRecs();
        logger.info({ shops: count }, "recs-dispatch: nightly shop runs enqueued");
    }
}
