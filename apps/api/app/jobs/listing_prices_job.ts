import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Every minute (`listing-prices`, see `start/schedules.ts`): re-stamps the denormalized
 * `products.current_price` of products whose sale window or deal opened or closed on its own, so the
 * price sorts and filters are at most a minute behind a time boundary. Rides the `messages` queue
 * because every worker runs it (like the other sweeps).
 */
export default class ListingPricesJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "2m" };

    async execute() {
        const { restampDriftedListingPrices } = await import("#services/catalog/listing_prices");
        await lock.createLock("listing-prices", "2m").runImmediately(async () => {
            await restampDriftedListingPrices();
        });
    }
}
