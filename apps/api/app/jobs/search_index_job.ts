import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { exponentialBackoff, Job } from "@adonisjs/queue";

export interface SearchIndexPayload {
    /** Tenant id as a string (bigint-safe in the JSON payload). */
    tenantId: string;
    productIds: number[];
    taxonomy: boolean;
    full: boolean;
}

/**
 * Brings one tenant's Meilisearch indexes up to date after committed writes (queued by
 * `#services/search/sync`) or on demand (`search:reindex`). Reads the rows back from Postgres inside
 * the tenant's RLS context, so a document is always built from the tenant's own committed rows and
 * written to the index named after that tenant. A per-tenant lock keeps a full rebuild and an
 * incremental update from interleaving; one that cannot get the lock retries. Retries with backoff
 * while Meilisearch is unreachable; Postgres serves the searches meanwhile.
 */
export default class SearchIndexJob extends Job<SearchIndexPayload> {
    static options = {
        queue: "default",
        retry: { maxRetries: 5, backoff: exponentialBackoff({ baseDelay: "5s", maxDelay: "5m" }) },
        timeout: "15m",
    };

    async execute() {
        const { searchEngine } = await import("#services/search/engine");
        const { applySearchChanges } = await import("#services/search/indexer");
        const engine = searchEngine();
        if (engine === null) return;
        const tenantId = BigInt(this.payload.tenantId);
        const [acquired] = await lock.createLock(`search-index:${tenantId}`, "15m").runImmediately(async () => {
            await applySearchChanges(engine, tenantId, {
                productIds: this.payload.productIds,
                taxonomy: this.payload.taxonomy,
                full: this.payload.full,
            });
        });
        if (!acquired) throw new Error(`search index of tenant ${tenantId} is busy; retrying`);
    }

    async failed(error: Error) {
        logger.error(
            { err: error, tenant_id: this.payload.tenantId },
            "search index sync gave up; run `node ace search:reindex`",
        );
    }
}
