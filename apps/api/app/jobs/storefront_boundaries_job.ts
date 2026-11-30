import cache from "@adonisjs/cache/services/main";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/** Where the last sweep stopped (ms epoch), shared by every worker through the cache's Redis tier. */
const WATERMARK_KEY = "storefront:boundaries:watermark";

/** A watermark older than this is not caught up: the web's 5-minute TTL already covered the gap. */
const MAX_LOOKBACK_MS = 10 * 60_000;
/** First run (no watermark): look back this far. */
const DEFAULT_LOOKBACK_MS = 2 * 60_000;

/**
 * Every minute (`storefront-boundaries`, see `start/schedules.ts`): revalidates the storefront tags
 * of sale windows, deals, banners and Composer slides that opened or closed since the previous run
 * (`#services/storefront_revalidate/boundaries`). The window is `(watermark, now]`, so consecutive
 * runs never send a boundary twice; a lock keeps two workers from sweeping the same window. Rides
 * the `messages` queue because every worker runs it (like the other sweeps).
 */
export default class StorefrontBoundariesJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "1m" };

    async execute() {
        const { sweepStorefrontBoundaries } = await import("#services/storefront_revalidate/boundaries");
        const { drainStorefrontRevalidation } = await import("#services/storefront_revalidate/notifier");
        await lock.createLock("storefront-boundaries", "1m").runImmediately(async () => {
            const now = Date.now();
            const stored = Number(await cache.get({ key: WATERMARK_KEY }));
            const from =
                Number.isFinite(stored) && stored > 0 && now - stored <= MAX_LOOKBACK_MS ? stored : now - DEFAULT_LOOKBACK_MS;
            await sweepStorefrontBoundaries(new Date(from), new Date(now));
            await cache.set({ key: WATERMARK_KEY, value: now, ttl: "1h" });
            await drainStorefrontRevalidation();
        });
    }
}
