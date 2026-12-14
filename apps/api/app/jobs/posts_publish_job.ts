import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Every minute (`posts-publish`, see `start/schedules.ts`), under a lock: publishes the blog posts
 * whose scheduled time has come (`#services/posts/scheduled_publish`).
 */
export default class PostsPublishJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "1m" };

    async execute() {
        const { publishDuePosts } = await import("#services/posts/scheduled_publish");
        const { drainStorefrontRevalidation } = await import("#services/storefront_revalidate/notifier");
        const [acquired, published] = await lock.createLock("posts-publish", "1m").runImmediately(() => publishDuePosts());
        if (!acquired) return;
        await drainStorefrontRevalidation();
        if (published && published > 0) logger.info({ count: published }, "posts-publish: scheduled posts published");
    }
}
