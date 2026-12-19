import cache from "@adonisjs/cache/services/main";
import logger from "@adonisjs/core/services/logger";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { CacheTags } from "#services/cache_keys";
import { recordCacheInvalidate } from "#services/metrics/domain_metrics";
import { notifyStorefront, notifyStorefrontKinds, purgeStorefront } from "#services/storefront_revalidate/notifier";
import type { StorefrontTagKind } from "#services/storefront_revalidate/tags";
import { maybeTenantContext } from "#services/tenant_context";

/**
 * Acting tenant id, required on every invalidation. The tags it deletes are tenant-namespaced
 * (`tenantSegment(tenantId):…`), so a write must invalidate **its own** tenant's tags — a global or
 * wrong-tenant delete would leave another tenant serving stale data. Every write path here runs
 * under `tenant_context_middleware`, so callers pass `currentTenantId()`.
 */
type TenantId = number | string | bigint;
type ProductId = bigint | number;

/** Tags queued on a still-open transaction, flushed once when it commits (dropped on rollback). */
const pending = new WeakMap<TransactionClientContract, Set<string>>();

async function deleteNow(tags: readonly string[]): Promise<void> {
    if (tags.length === 0) return;
    try {
        await cache.deleteByTag({ tags: [...tags] });
        recordCacheInvalidate(tags);
    } catch (error) {
        logger.error({ err: error, tags }, "cache invalidation failed");
    }
}

/**
 * The transaction a bust must wait for: the active tenant context's (request or job), else the one
 * the writer passed, else none (a global path that already committed, a command, a test).
 */
function owningTransaction(trx?: TransactionClientContract | null): TransactionClientContract | null {
    const store = maybeTenantContext();
    if (store?.isOpen && !store.trx.isCompleted) return store.trx;
    if (trx && !trx.isCompleted) return trx;
    return null;
}

/**
 * Delete `tags` **after the owning transaction commits**. Busting only inside the transaction let a
 * concurrent cache miss refill the entry from pre-commit rows and serve it for the full TTL; now the
 * authoritative delete runs in the transaction's `after("commit")` hook (awaited by `commit()`, so
 * the response still leaves after the bust), and every bust of one transaction is coalesced into a
 * single `deleteByTag`. An immediate delete still runs too, so a read later in the same request
 * (which sees its own uncommitted rows) is not served the old entry; whatever that read or a
 * concurrent one stores before the commit is dropped by the after-commit delete. With no open
 * transaction it runs once, at once. Failures are logged, never thrown: the write already committed
 * and the TTL is the safety net.
 *
 * This is also the single seam the storefront revalidation webhook hooks into (one dispatch per
 * commit).
 */
export async function bustAfterCommit(tags: readonly string[], trx?: TransactionClientContract | null): Promise<void> {
    if (tags.length === 0) return;
    const owner = owningTransaction(trx);
    await deleteNow(tags);
    if (!owner) {
        notifyStorefront(tags);
        return;
    }
    let queued = pending.get(owner);
    if (!queued) {
        const fresh = new Set<string>();
        queued = fresh;
        pending.set(owner, fresh);
        owner.after("commit", async () => {
            pending.delete(owner);
            await deleteNow([...fresh]);
            notifyStorefront(fresh);
        });
        owner.after("rollback", async () => {
            pending.delete(owner);
        });
    }
    for (const tag of tags) queued.add(tag);
}

/**
 * Run an idempotent cache delete now and again after the owning transaction commits (see
 * {@link bustAfterCommit}). For deletes that are not tag deletes (`SettingsService` drops a single
 * key). Errors are logged, never thrown.
 */
export async function afterCommit(work: () => Promise<void>, trx?: TransactionClientContract | null): Promise<void> {
    const guarded = async () => {
        try {
            await work();
        } catch (error) {
            logger.error({ err: error }, "after-commit cache work failed");
        }
    };
    const owner = owningTransaction(trx);
    await guarded();
    if (owner) owner.after("commit", guarded);
}

/**
 * Run `work` once the owning transaction commits (at once when there is none); skipped on rollback.
 * For side effects that must never see uncommitted rows or fire for a rolled-back write: the
 * storefront webhook and the search index sync. Errors are logged, never thrown.
 */
export function onCommit(work: () => void | Promise<void>, trx?: TransactionClientContract | null): void {
    const guarded = async () => {
        try {
            await work();
        } catch (error) {
            logger.error({ err: error }, "after-commit work failed");
        }
    };
    const owner = owningTransaction(trx);
    if (owner) owner.after("commit", guarded);
    else void guarded();
}

/**
 * Settings groups whose values change what a shopper sees on a cached storefront page, and the
 * storefront kinds each one feeds. The API keys these reads by value (the merchandising flags are
 * part of the deals / home-collections cache keys), so only the web needs telling.
 */
const STOREFRONT_SETTINGS_KINDS: Record<string, StorefrontTagKind[]> = {
    /** `deals_fallback` / `collections_fallback`: the deals band and the home's automatic rails. */
    merchandising: ["deals", "collections"],
};

/** Search index sync, loaded lazily so a command that never writes products does not import Meilisearch. */
function syncSearch(
    tenantId: TenantId,
    scope: { productIds?: ReadonlyArray<ProductId>; taxonomy?: boolean },
    trx?: TransactionClientContract | null,
): void {
    onCommit(async () => {
        const { queueSearchSync } = await import("#services/search/sync");
        queueSearchSync(tenantId, {
            productIds: scope.productIds ? scope.productIds.map(Number) : [],
            taxonomy: scope.taxonomy ?? false,
        });
    }, trx);
}

/** Every per-tenant tag a storefront response can carry: the "purge this shop" set. */
function everyStorefrontTag(tenantId: TenantId): string[] {
    return [
        CacheTags.catalogProducts(tenantId),
        CacheTags.catalogCategories(tenantId),
        CacheTags.catalogTaxonomy(tenantId),
        CacheTags.shippingZones(tenantId),
        CacheTags.currency(tenantId),
        CacheTags.storefrontTenant(tenantId),
        CacheTags.storefrontDesign(tenantId),
        CacheTags.storefrontPageIndex(tenantId),
        CacheTags.storefrontPageRefs(tenantId),
        CacheTags.storefrontSitemap(tenantId),
        CacheTags.storefrontPostIndex(tenantId),
        CacheTags.storefrontPosts(tenantId),
        CacheTags.storefrontPostRefs(tenantId),
        CacheTags.storefrontPostTaxonomy(tenantId),
        CacheTags.merchandisingCollections(tenantId),
        CacheTags.merchandisingDeals(tenantId),
    ];
}

/**
 * The tags of every payload that embeds resolved refs (media, collections, categories, linked
 * pages): the published design, every content page and every blog post payload and card. One list,
 * so a helper that busts the design for its refs can never forget the pages or the posts.
 */
function refTags(tenantId: TenantId): string[] {
    return [CacheTags.storefrontDesign(tenantId), CacheTags.storefrontPageRefs(tenantId), CacheTags.storefrontPostRefs(tenantId)];
}

function postTags(tenantId: TenantId, postIds: ReadonlyArray<number | bigint>): string[] {
    return [...new Set(postIds.map(Number))].map((id) => CacheTags.storefrontPost(tenantId, id));
}

function pageTags(tenantId: TenantId, pageIds: ReadonlyArray<number | bigint>): string[] {
    return [...new Set(pageIds.map(Number))].map((id) => CacheTags.storefrontPage(tenantId, id));
}

function productTags(tenantId: TenantId, productIds: ReadonlyArray<ProductId>): string[] {
    return [...new Set(productIds.map(Number))].map((id) => CacheTags.catalogProduct(tenantId, id));
}

/**
 * Thin wrappers named for the *intent* of the write. Centralising here keeps every controller's
 * mental model "I wrote a product, so I invalidate the product cache" without each controller needing
 * to remember which tags it owns. Update the mapping in one place and every caller catches up.
 *
 * Every method defers to {@link bustAfterCommit}: callers keep `await`ing them, and the delete lands
 * after their transaction commits. Each delete also ticks
 * `raayti_cache_operations_total{outcome="invalidate"}`.
 *
 * Listed alphabetically by domain to make grep-driven audits ("which tags fire when X changes?")
 * a one-look exercise.
 */
export const CacheInvalidation = {
    /**
     * Catalog write touched one product (admin product CRUD, variation CRUD, stock editor). Invalidates
     * the broad list tag (every list, rail, count, collection header and detail) and the per-id tag
     * (detail + variations).
     */
    productChanged: async (tenantId: TenantId, productId: ProductId, trx?: TransactionClientContract | null): Promise<void> => {
        await bustAfterCommit([CacheTags.catalogProducts(tenantId), ...productTags(tenantId, [productId])], trx);
        syncSearch(tenantId, { productIds: [productId] }, trx);
        /** `recs-content`: the saved product's content list within about a minute. */
        onCommit(async () => {
            const { queueRecsContent } = await import("#services/recs/content_refresh");
            queueRecsContent(tenantId, [Number(productId)]);
        }, trx);
    },

    /** Batch product write (bulk edit, import, import rollback) — the list tag once + each per-id tag. */
    productsChanged: async (
        tenantId: TenantId,
        productIds: ReadonlyArray<ProductId>,
        trx?: TransactionClientContract | null,
    ): Promise<void> => {
        await bustAfterCommit([CacheTags.catalogProducts(tenantId), ...productTags(tenantId, productIds)], trx);
        syncSearch(tenantId, { productIds }, trx);
    },

    /**
     * A stock movement (order, refund, return, admin adjustment). Storefront payloads show only the
     * stock *status* and the "only N left" count below the public threshold, so a quantity-only change
     * above it busts nothing. `listed` (a status flip) also busts every list: cards show "sold out" and
     * the `stock_status` filter moves the product between lists.
     */
    stockChanged: async (
        tenantId: TenantId,
        productId: ProductId,
        change: { statusFlipped: boolean; lowStockVisible: boolean },
        trx?: TransactionClientContract | null,
    ): Promise<void> => {
        if (change.statusFlipped) {
            await bustAfterCommit([CacheTags.catalogProducts(tenantId), ...productTags(tenantId, [productId])], trx);
            /** The search ranks in-stock products first. */
            syncSearch(tenantId, { productIds: [productId] }, trx);
        } else if (change.lowStockVisible) {
            await bustAfterCommit(productTags(tenantId, [productId]), trx);
        }
    },

    /**
     * A review was created, moderated, edited, replied to or deleted. When the product's approved set
     * changed (`aggregate`), the rating and review count on its cards and detail and the `popularity`
     * sort move too.
     */
    reviewsChanged: async (
        tenantId: TenantId,
        productId: ProductId,
        aggregate: boolean,
        trx?: TransactionClientContract | null,
    ): Promise<void> => {
        const tags = [CacheTags.catalogReviews(tenantId, Number(productId))];
        if (aggregate) tags.push(CacheTags.catalogProducts(tenantId), ...productTags(tenantId, [productId]));
        await bustAfterCommit(tags, trx);
        /** Review count is a search ranking signal. */
        if (aggregate) syncSearch(tenantId, { productIds: [productId] }, trx);
    },

    /**
     * A media row was edited (alt text) or deleted. Its URL and alt are embedded in product payloads,
     * category and brand images and the published design's resolved refs.
     */
    mediaChanged: async (tenantId: TenantId, productIds: ReadonlyArray<ProductId>): Promise<void> => {
        await bustAfterCommit([
            CacheTags.catalogProducts(tenantId),
            ...productTags(tenantId, productIds),
            CacheTags.catalogCategories(tenantId),
            CacheTags.catalogTaxonomy(tenantId),
            ...refTags(tenantId),
        ]);
    },

    /**
     * The nightly `recs-stats` run moved a product's frozen `popularity_rank` (or the shop's
     * `ranked_by` basis): every list sorted by `popularity` (and its storefront tags) is stale.
     * Product details do not carry the rank, so only the list tag goes.
     */
    popularityRanksChanged: async (tenantId: TenantId, trx?: TransactionClientContract | null): Promise<void> => {
        await bustAfterCommit([CacheTags.catalogProducts(tenantId)], trx);
    },

    /**
     * The nightly `recs-neighbors` run changed some products' neighbour lists: their `recs` tags,
     * or one coarse shop-wide tag when more than `coarseAbove` products changed.
     */
    neighborsChanged: async (
        tenantId: TenantId,
        productIds: ReadonlyArray<ProductId>,
        trx?: TransactionClientContract | null,
        coarseAbove = 200,
    ): Promise<void> => {
        const ids = [...new Set(productIds.map(Number))];
        if (ids.length === 0) return;
        await bustAfterCommit(
            ids.length > coarseAbove ? [CacheTags.recsAll(tenantId)] : ids.map((id) => CacheTags.recsProduct(tenantId, id)),
            trx,
        );
    },

    /** A deal was written: the deals block and every product payload that may carry it. */
    dealsChanged: async (
        tenantId: TenantId,
        productIds: ReadonlyArray<ProductId>,
        trx?: TransactionClientContract | null,
    ): Promise<void> => {
        await bustAfterCommit(
            [CacheTags.merchandisingDeals(tenantId), CacheTags.catalogProducts(tenantId), ...productTags(tenantId, productIds)],
            trx,
        );
    },

    /** A collection was written: collection pages, home rails and `?collection=` listings. */
    collectionsChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit([
            CacheTags.merchandisingCollections(tenantId),
            CacheTags.catalogProducts(tenantId),
            ...refTags(tenantId),
        ]);
    },

    /**
     * Taxonomy write (category, tag, brand, attribute, attribute term). The blast radius is fine
     * here — these change rarely. Product payloads embed category / brand / tag names and slugs, so
     * the product lists and details go too.
     */
    taxonomyChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit([
            CacheTags.catalogTaxonomy(tenantId),
            CacheTags.catalogCategories(tenantId),
            CacheTags.catalogProducts(tenantId),
            ...refTags(tenantId),
        ]);
        /** Product search documents embed category, brand and tag names; suggestions list them. */
        syncSearch(tenantId, { taxonomy: true });
    },

    /** Customer write (admin CRUD, order state transitions, refunds). */
    customerChanged: async (tenantId: TenantId, customerId: bigint | number | null | undefined): Promise<void> => {
        const tags: string[] = [
            CacheTags.adminCustomers(tenantId),
            CacheTags.adminReports(tenantId),
            CacheTags.regionalProvinces(tenantId),
        ];
        if (customerId !== null && customerId !== undefined) {
            tags.push(CacheTags.adminCustomer(tenantId, Number(customerId)));
        }
        await bustAfterCommit(tags);
    },

    /**
     * A Composer design was published or restored: the published design and the tenant profile
     * (publish projects the theme into the public branding).
     */
    designPublished: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit([CacheTags.storefrontDesign(tenantId), CacheTags.storefrontTenant(tenantId)]);
    },

    /**
     * Something every resolved ref may embed changed without a more specific helper (a media
     * library edit through another path, a bulk fix): the design and every page payload.
     */
    refsChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit(refTags(tenantId));
    },

    /**
     * A content page body went live (publish, restore, scheduled run): its payload and the sitemap
     * (`lastmod`). When the publish changed whether the page is live (first publish, `show: true`)
     * its links in the design and other pages start resolving, and the index changes.
     */
    pagePublished: async (tenantId: TenantId, pageId: number | bigint, options: { livenessChanged: boolean }): Promise<void> => {
        const tags = [...pageTags(tenantId, [pageId]), CacheTags.storefrontSitemap(tenantId)];
        if (options.livenessChanged) {
            tags.push(CacheTags.storefrontPageIndex(tenantId), ...refTags(tenantId));
        }
        await bustAfterCommit(tags);
    },

    /**
     * Pages' meta changed. SEO / noindex / OG image only: their payloads and the sitemap.
     * `linkAffecting` (slug, title, visibility, trash, restore, delete, create): links to them
     * resolve differently everywhere, so also the index, the design and every page
     * payload (`pagerefs`).
     */
    pagesChanged: async (
        tenantId: TenantId,
        pageIds: ReadonlyArray<number | bigint>,
        options: { linkAffecting: boolean },
    ): Promise<void> => {
        const tags = [...pageTags(tenantId, pageIds), CacheTags.storefrontSitemap(tenantId)];
        if (options.linkAffecting) {
            tags.push(CacheTags.storefrontPageIndex(tenantId), ...refTags(tenantId));
        }
        await bustAfterCommit(tags);
    },

    /**
     * A post body went live (publish, version restore, scheduled run, bulk publish): its payload,
     * every list and the related cards (`posts`) and the sitemap (`lastmod`). When the publish changed
     * whether the post is live (the first publish) or its title (link labels), its links resolve
     * differently everywhere, so the index, the design and every page and post payload go too.
     */
    postPublished: async (
        tenantId: TenantId,
        postId: number | bigint,
        options: { livenessChanged: boolean; titleChanged?: boolean },
    ): Promise<void> => {
        const tags = [
            ...postTags(tenantId, [postId]),
            CacheTags.storefrontPosts(tenantId),
            CacheTags.storefrontSitemap(tenantId),
        ];
        if (options.livenessChanged || options.titleChanged) {
            tags.push(CacheTags.storefrontPostIndex(tenantId), ...refTags(tenantId));
        }
        await bustAfterCommit(tags);
    },

    /**
     * Posts' meta or state changed (the admin meta form, visibility, trash, restore, delete, bulk,
     * pin order): their payloads, every list (`posts`) and the sitemap. `linkAffecting` (slug,
     * visibility, trash, restore, delete): links to them resolve differently everywhere, so also the
     * index, the design and every page and post payload. `taxonomyAffecting` (categories, tags,
     * primary category): the archive counts in the index and the taxonomy reads.
     */
    postsChanged: async (
        tenantId: TenantId,
        postIds: ReadonlyArray<number | bigint>,
        options: { linkAffecting?: boolean; taxonomyAffecting?: boolean } = {},
    ): Promise<void> => {
        const tags = [...postTags(tenantId, postIds), CacheTags.storefrontPosts(tenantId), CacheTags.storefrontSitemap(tenantId)];
        if (options.linkAffecting || options.taxonomyAffecting) tags.push(CacheTags.storefrontPostIndex(tenantId));
        if (options.linkAffecting) tags.push(...refTags(tenantId));
        if (options.taxonomyAffecting) tags.push(CacheTags.storefrontPostTaxonomy(tenantId));
        await bustAfterCommit(tags);
    },

    /**
     * The public comment count of posts moved (a comment approved, rejected, deleted, published at
     * once, or a thread root hidden): their payloads and every list, since cards carry the count.
     * The comment list itself is never cached (it carries the viewer's own votes and drafts).
     */
    postCommentsChanged: async (tenantId: TenantId, postIds: ReadonlyArray<number | bigint>): Promise<void> => {
        if (postIds.length === 0) return;
        await bustAfterCommit([...postTags(tenantId, postIds), CacheTags.storefrontPosts(tenantId)]);
    },

    /**
     * A blog category or tag was created, edited, deleted, merged or moved: the taxonomy reads, every
     * list and post (they embed category and tag names), the index (archive slugs and counts), the
     * sitemap and every payload that may link to a category.
     */
    postTaxonomyChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit([
            CacheTags.storefrontPostTaxonomy(tenantId),
            CacheTags.storefrontPosts(tenantId),
            CacheTags.storefrontPostIndex(tenantId),
            CacheTags.storefrontSitemap(tenantId),
            ...refTags(tenantId),
        ]);
    },

    /** The shop's General settings address changed: `contact_details` shows it on content pages. */
    storeAddressChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit([CacheTags.storefrontPageRefs(tenantId)]);
    },

    /** The shop's display-currency settings changed (General settings → currency / price format). */
    currencyChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit([CacheTags.currency(tenantId), CacheTags.storefrontTenant(tenantId)]);
    },

    /**
     * A control-plane change to the shop itself (template, status, domain, plan, currency_code): every
     * storefront entry of that tenant. The control-plane resolution tag is busted separately
     * (`invalidateTenantResolution`).
     */
    tenantChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit(everyStorefrontTag(tenantId));
        /** One bare `t:{slug}` purge instead of every kind (it also covers kinds the API has no tag for). */
        onCommit(() => purgeStorefront(tenantId));
    },

    /**
     * A settings group was written. Only groups a cached storefront page reads reach the web
     * ({@link STOREFRONT_SETTINGS_KINDS}); the API's own settings cache is dropped by
     * `SettingsService.invalidate`.
     */
    settingsChanged: async (tenantId: TenantId | null, group: string): Promise<void> => {
        /** The recommendations switch feeds the public tenant profile's `recs_active` (an API cache too). */
        if (tenantId !== null && group === "recommendations") {
            await bustAfterCommit([CacheTags.storefrontTenant(tenantId)]);
            return;
        }
        const kinds = STOREFRONT_SETTINGS_KINDS[group];
        if (tenantId === null || !kinds) return;
        onCommit(() => notifyStorefrontKinds(tenantId, kinds));
    },

    /**
     * The platform rollout moved this shop in or out of personal recommendations: the public tenant
     * profile carries `recs_active` (`recs:rollout`).
     */
    recsActivationChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit([CacheTags.storefrontTenant(tenantId)]);
    },

    /** Shipping zone / method / rate write. */
    shippingZonesChanged: async (tenantId: TenantId): Promise<void> => {
        await bustAfterCommit([CacheTags.shippingZones(tenantId)]);
    },
} as const;
