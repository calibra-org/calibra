import cache from "@adonisjs/cache/services/main";
import type { HttpContext } from "@adonisjs/core/http";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import Collection from "#models/collection";
import CollectionProduct from "#models/collection_product";
import CollectionTranslation from "#models/collection_translation";
import Media from "#models/media";
import Product from "#models/product";
import { assertShopperTextsSafe, translationTexts } from "#services/ai/dlp";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { collectionProductIds, normalizeRules, ruleMatchCount } from "#services/merchandising/collection_rules";
import { preloadDeals } from "#services/merchandising/deal_rules";
import { readMerchandisingSettings } from "#services/merchandising/merchandising_settings";
import { loadSampleFlags } from "#services/samples/sample_flags";
import { currentTenantId, maybeTenantId } from "#services/tenant_context";
import CollectionTransformer from "#transformers/collection_transformer";
import ProductTransformer from "#transformers/product_transformer";

/**
 * Collections: the admin's reads and writes and the storefront's cached reads. Every query filters
 * on the active tenant explicitly on top of RLS, so a foreign id is a 404 even on a connection that
 * bypasses RLS. Cross-field rules answer with stable `collection.*` rule codes.
 */

export const COLLECTION_LOCALES = ["fa", "en"] as const;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Most hand-picked items one manual collection may hold. */
export const MAX_COLLECTION_ITEMS = 200;

function tenantScoped<Q extends { where: (column: string, value: string) => unknown }>(query: Q, column: string): Q {
    const tenantId = maybeTenantId();
    if (tenantId !== null) query.where(column, String(tenantId));
    return query;
}

function scoped(query: ModelQueryBuilderContract<typeof Collection>): ModelQueryBuilderContract<typeof Collection> {
    tenantScoped(query, "collections.tenant_id");
    return query
        .preload("translations")
        .preload("image")
        .preload("items", (q) => q.orderBy("position", "asc").orderBy("id", "asc"));
}

export async function findCollection(id: number): Promise<Collection | null> {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    return scoped(Collection.query().where("id", id)).first();
}

/** Every collection in display (drag-and-drop) order. */
export async function listCollections(): Promise<Collection[]> {
    return scoped(Collection.query()).orderBy("position", "asc").orderBy("id", "asc");
}

/** A public collection by its slug (the storefront page and `GET /products?collection=`). */
export async function findPublicCollection(slug: string): Promise<Collection | null> {
    const normalized = slug.trim().toLowerCase();
    if (!SLUG_RE.test(normalized)) return null;
    return scoped(Collection.query().where("slug", normalized).where("is_public", true)).first();
}

/**
 * How many products each collection holds right now: published hand-picked items, or the rule's
 * matches capped at its limit. One query per rule collection.
 */
export async function collectionCounts(rows: readonly Collection[]): Promise<Map<number, number>> {
    const counts = new Map<number, number>();
    const manualIds = rows
        .filter((row) => row.type === "manual")
        .flatMap((row) => row.items.map((item) => Number(item.productId)));
    const published = new Set<number>();
    if (manualIds.length > 0) {
        const products = await Product.query()
            .apply((scopes) => scopes.published())
            .whereIn("id", [...new Set(manualIds)])
            .select("id");
        for (const product of products) published.add(Number(product.id));
    }
    for (const row of rows) {
        if (row.type === "manual") {
            counts.set(Number(row.id), row.items.filter((item) => published.has(Number(item.productId))).length);
        } else {
            const rules = normalizeRules(row.rules);
            counts.set(Number(row.id), Math.min(rules.limit, await ruleMatchCount(rules)));
        }
    }
    return counts;
}

function rule(ctx: HttpContext, key: string, fallback: string, field: string, data: Record<string, unknown> = {}): never {
    throw new BusinessRuleException(ctx.i18n.t(`messages.errors.collections.${key}`, data, fallback), `collection.${key}`, {
        field,
        ...data,
    });
}

/** The validated write payload (create or update). `undefined` = leave as is, `null` = clear. */
export interface CollectionWrite {
    slug?: string;
    type?: "manual" | "rule";
    rules?: Record<string, unknown>;
    image_media_id?: number | null;
    is_public?: boolean;
    show_on_home?: boolean;
    translations?: Array<{ locale: (typeof COLLECTION_LOCALES)[number]; title: string; description?: string | null }>;
    product_ids?: number[];
}

async function assertImage(ctx: HttpContext, id: number): Promise<void> {
    const media = await tenantScoped(Media.query().where("id", id), "tenant_id").first();
    if (!media) rule(ctx, "media_not_found", "Image not found", "image_media_id");
    if (!(media.mime ?? "").startsWith("image/")) rule(ctx, "media_not_image", "Only images can be used", "image_media_id");
}

async function assertProducts(ctx: HttpContext, ids: readonly number[]): Promise<void> {
    if (ids.length === 0) return;
    const found = await tenantScoped(
        Product.query()
            .whereIn("id", [...ids])
            .whereNull("deleted_at"),
        "tenant_id",
    ).select("id");
    if (found.length !== new Set(ids).size) rule(ctx, "product_not_found", "Some products were not found", "product_ids");
}

/**
 * Validates `payload` against the shop's data and applies it to `collection` (new or loaded),
 * writing the row, its translations and (manual) its ordered items. Returns whether anything
 * changed — a PATCH that repeats the stored values writes nothing, so the caller skips the audit
 * row and the cache invalidation (settle-then-persist on the public / home switches).
 */
export async function applyCollectionWrite(ctx: HttpContext, collection: Collection, payload: CollectionWrite): Promise<boolean> {
    const isNew = !collection.$isPersisted;
    if (ctx.mcp) {
        const stored = new Map(
            (isNew ? [] : (collection.translations ?? [])).map((row) => [
                row.locale,
                { title: row.title, description: row.description },
            ]),
        );
        await assertShopperTextsSafe(translationTexts(payload.translations as never, ["title", "description"], stored), ctx.mcp);
    }
    if (payload.slug !== undefined) {
        const slug = payload.slug.trim().toLowerCase();
        if (!SLUG_RE.test(slug)) rule(ctx, "invalid_slug", "Use lowercase latin letters, digits and dashes", "slug");
        if (slug !== collection.slug) {
            const taken = await tenantScoped(Collection.query().where("slug", slug), "tenant_id").first();
            if (taken && Number(taken.id) !== Number(collection.id ?? 0))
                rule(ctx, "slug_taken", "This address is already used", "slug");
            collection.slug = slug;
        }
    }
    if (isNew && !collection.slug) rule(ctx, "invalid_slug", "Use lowercase latin letters, digits and dashes", "slug");
    if (payload.image_media_id !== undefined && payload.image_media_id !== null) await assertImage(ctx, payload.image_media_id);
    if (payload.product_ids !== undefined) {
        if (payload.product_ids.length > MAX_COLLECTION_ITEMS) {
            rule(ctx, "too_many_items", "Too many products", "product_ids", { max: MAX_COLLECTION_ITEMS });
        }
        await assertProducts(ctx, payload.product_ids);
    }
    if (isNew && !(payload.translations ?? []).some((t) => t.locale === "fa" && t.title.trim() !== "")) {
        rule(ctx, "title_required", "Enter a Persian title", "translations");
    }

    if (isNew) {
        collection.type = payload.type ?? "manual";
        collection.rules = normalizeRules(payload.rules ?? {});
        collection.isPublic = payload.is_public ?? true;
        collection.showOnHome = payload.show_on_home ?? false;
        collection.imageMediaId = payload.image_media_id ?? null;
        const positions = tenantScoped(Collection.query().max("position as max"), "tenant_id");
        const last = await positions.first();
        collection.position = Number((last as unknown as { $extras: { max: number | null } } | null)?.$extras.max ?? -1) + 1;
    } else {
        if (payload.type !== undefined) collection.type = payload.type;
        if (payload.rules !== undefined) {
            const next = normalizeRules(payload.rules);
            if (JSON.stringify(next) !== JSON.stringify(normalizeRules(collection.rules))) collection.rules = next;
        }
        if (payload.is_public !== undefined) collection.isPublic = payload.is_public;
        if (payload.show_on_home !== undefined) collection.showOnHome = payload.show_on_home;
        if (payload.image_media_id !== undefined) {
            const current = collection.imageMediaId === null ? null : Number(collection.imageMediaId);
            if (current !== payload.image_media_id) collection.imageMediaId = payload.image_media_id;
        }
    }

    let changed = isNew || collection.$isDirty;
    if (changed) await collection.save();

    for (const input of payload.translations ?? []) {
        const existing = (isNew ? [] : (collection.translations ?? [])).find((row) => row.locale === input.locale) ?? null;
        const title = input.title.trim();
        const description = input.description === undefined ? undefined : (input.description?.trim() ?? "") || null;
        if (!existing && title === "") continue;
        const row = existing ?? new CollectionTranslation();
        if (!existing) {
            row.collectionId = collection.id;
            row.locale = input.locale;
            row.description = null;
        }
        row.title = title;
        if (description !== undefined) row.description = description;
        if (!existing || row.$isDirty) {
            await row.save();
            changed = true;
        }
    }

    if (payload.product_ids !== undefined) {
        const current = isNew ? [] : (collection.items ?? []).map((item) => Number(item.productId));
        const next = [...new Set(payload.product_ids)];
        if (current.join(",") !== next.join(",")) {
            await CollectionProduct.query().where("collection_id", Number(collection.id)).delete();
            for (const [position, productId] of next.entries()) {
                await CollectionProduct.create({ collectionId: collection.id, productId, position });
            }
            changed = true;
        }
    }
    return changed;
}

/** The collection header the storefront page reads (cached; busted by every collection write). */
export async function loadStorefrontCollection(slug: string, locale: string) {
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.merchandising.collection(tenantId, slug.trim().toLowerCase(), locale),
        ttl: "5m",
        /** The header carries `product_count`, which every product write can move. */
        tags: [CacheTags.merchandisingCollections(tenantId), CacheTags.catalogProducts(tenantId)],
        factory: async () => {
            const found = await findPublicCollection(slug);
            if (!found) return null;
            const counts = await collectionCounts([found]);
            return new CollectionTransformer(found, locale).forStorefront(counts.get(Number(found.id)) ?? 0);
        },
    });
}

/**
 * The home rails: every public collection marked "show on home", in collection order, with its
 * first `limit` products (empty collections dropped). `fallback` tells the storefront whether to
 * keep its automatic picks rail when no collection rail is live.
 */
export async function loadHomeCollections(locale: string, limit: number) {
    const { collectionsFallback } = await readMerchandisingSettings();
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.merchandising.homeCollections(tenantId, { limit, fallback: collectionsFallback }, locale),
        ttl: "60s",
        tags: [CacheTags.merchandisingCollections(tenantId), CacheTags.catalogProducts(tenantId)],
        factory: async () => {
            const rows = await scoped(Collection.query().where("is_public", true).where("show_on_home", true))
                .orderBy("position", "asc")
                .orderBy("id", "asc")
                .limit(8);
            const rails = [];
            for (const row of rows) {
                const ids = (await collectionProductIds(row)).slice(0, limit);
                if (ids.length === 0) continue;
                const products = await Product.query()
                    .apply((scopes) => scopes.published())
                    .whereIn("id", ids)
                    .preload("translations")
                    .preload("images", (q) => q.preload("media"))
                    .preload("inventoryItems")
                    .preload("deals", preloadDeals);
                const rank = new Map(ids.map((id, index) => [id, index]));
                products.sort((a, b) => (rank.get(Number(a.id)) ?? 0) - (rank.get(Number(b.id)) ?? 0));
                if (products.length === 0) continue;
                await loadSampleFlags("product", products);
                rails.push({
                    collection: new CollectionTransformer(row, locale).forStorefront(products.length),
                    products: products.map((product) => new ProductTransformer(product, locale).toObject()),
                });
            }
            return { fallback_enabled: collectionsFallback, rails };
        },
    });
}
