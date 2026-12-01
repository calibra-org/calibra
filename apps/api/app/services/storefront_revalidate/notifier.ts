import logger from "@adonisjs/core/services/logger";
import { randomUUID } from "node:crypto";

import { storefrontConfig } from "#config/storefront";
import { recordStorefrontRevalidate } from "#services/metrics/domain_metrics";
import { TenantCoalescer } from "#services/tenant_coalescer";

import { clearTenantSlugs, deliverRevalidation, revalidateEnabled, slugForTenant } from "./sender.js";
import { type StorefrontChange, type StorefrontTagKind, storefrontKindsByTenant, wireTags } from "./tags.js";

/**
 * After-commit storefront revalidation: every public write that busts the API's cache also tells
 * the web app which of ITS tags to drop, so a shopper sees the change on the next request (owner
 * decision: instant via tags, 5-minute TTL only as a safety net).
 *
 * Flow: `CacheInvalidation` → `bustAfterCommit` → (transaction commits) → {@link notifyStorefront}
 * → per-tenant 250 ms coalescing window → id → slug → one signed POST to
 * `<STOREFRONT_INTERNAL_URL>/internal/revalidate` → on failure `StorefrontRevalidateJob` retries with
 * backoff. A rolled-back write never notifies. Nothing here throws into the write path.
 */
const coalescer = new TenantCoalescer<StorefrontChange>({
    name: "storefront revalidate",
    windowMs: () => storefrontConfig.revalidate.coalesceMs,
    empty: () => ({ purge: false, kinds: new Set<StorefrontTagKind>() }),
    merge: (into, next) => {
        into.purge ||= next.purge;
        for (const kind of next.kinds) into.kinds.add(kind);
        return into;
    },
    flush: flushTenant,
});

async function flushTenant(tenantId: string, change: StorefrontChange): Promise<void> {
    if (!revalidateEnabled()) return;
    const slug = await slugForTenant(tenantId);
    if (slug === null) {
        recordStorefrontRevalidate("skipped");
        return;
    }
    const tags = wireTags(slug, change, storefrontConfig.revalidate.maxTagsPerRequest);
    const payload = { id: randomUUID(), tenantSlug: slug, tags };
    const outcome = await deliverRevalidation(payload);
    if (outcome !== "retry") return;
    try {
        const { default: StorefrontRevalidateJob } = await import("#jobs/storefront_revalidate_job");
        await StorefrontRevalidateJob.dispatch(payload).in(1000);
    } catch (error) {
        logger.error({ err: error, id: payload.id, tenant: slug }, "storefront revalidation retry dispatch failed");
    }
}

/**
 * Queue storefront revalidation for the API tags a write just busted (call after commit). Tags
 * without a storefront meaning are ignored; nothing is queued when the webhook is not configured.
 */
export function notifyStorefront(apiTags: Iterable<string>): void {
    if (!revalidateEnabled()) return;
    for (const [tenantId, kinds] of storefrontKindsByTenant(apiTags)) {
        coalescer.add(tenantId, { purge: false, kinds });
    }
}

/** Queue extra storefront kinds for one tenant (writes with no API tag of their own, e.g. settings). */
export function notifyStorefrontKinds(tenantId: string | number | bigint, kinds: Iterable<StorefrontTagKind>): void {
    if (!revalidateEnabled()) return;
    coalescer.add(tenantId, { purge: false, kinds: new Set(kinds) });
}

/** Queue a whole-shop purge (`t:{slug}`): template, status, domain, plan or currency code changed. */
export function purgeStorefront(tenantId: string | number | bigint): void {
    if (!revalidateEnabled()) return;
    coalescer.add(tenantId, { purge: true, kinds: new Set() });
}

/** Send every pending window now and wait (specs, graceful shutdown). */
export function drainStorefrontRevalidation(): Promise<void> {
    return coalescer.drain();
}

/** Drop pending windows without sending (specs). */
export function resetStorefrontRevalidation(): void {
    coalescer.clear();
    clearTenantSlugs();
}

/** Tenant ids with a pending window (specs). */
export function pendingStorefrontRevalidation(): string[] {
    return coalescer.pendingTenants();
}
