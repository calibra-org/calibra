import logger from "@adonisjs/core/services/logger";
import { exponentialBackoff, Job } from "@adonisjs/queue";

import { storefrontConfig } from "#config/storefront";
import { recordStorefrontRevalidate } from "#services/metrics/domain_metrics";
import { deliverRevalidation, type RevalidatePayload } from "#services/storefront_revalidate/sender";

/**
 * Retries one storefront revalidation POST that did not land on the first try (web down, deploy in
 * progress, timeout). The first attempt is made in-process by the notifier right after the 250 ms
 * coalescing window, so the common case needs no queue round trip; this job only carries the
 * retries: up to `storefrontConfig.revalidate.maxRetries` with exponential backoff (1 s → 1 min).
 * After that the web's 5-minute `cacheLife` revalidate is the safety net.
 */
export default class StorefrontRevalidateJob extends Job<RevalidatePayload> {
    static options = {
        queue: "default",
        retry: {
            maxRetries: storefrontConfig.revalidate.maxRetries,
            backoff: exponentialBackoff({ baseDelay: "1s", maxDelay: "1m" }),
        },
        timeout: "30s",
    };

    async execute() {
        const outcome = await deliverRevalidation(this.payload);
        if (outcome === "retry") {
            throw new Error(`storefront revalidation ${this.payload.id} not delivered yet`);
        }
    }

    async failed(error: Error) {
        recordStorefrontRevalidate("gave_up");
        logger.error(
            { err: error, id: this.payload.id, tenant: this.payload.tenantSlug, tags: this.payload.tags },
            "storefront revalidation gave up; the web's safety TTL applies",
        );
    }
}
