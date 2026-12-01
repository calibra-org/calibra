import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Every minute (`pages-publish`, see `start/schedules.ts`), under a lock: publishes the content
 * pages whose scheduled time has come (`#services/pages/scheduled_publish`).
 */
export default class PagesPublishJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "1m" };

    async execute() {
        const { publishDuePages } = await import("#services/pages/scheduled_publish");
        const { drainStorefrontRevalidation } = await import("#services/storefront_revalidate/notifier");
        const [acquired, published] = await lock.createLock("pages-publish", "1m").runImmediately(() => publishDuePages());
        if (!acquired) return;
        await drainStorefrontRevalidation();
        if (published && published > 0) logger.info({ count: published }, "pages-publish: scheduled pages published");
    }
}
