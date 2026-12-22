import type { HttpContext } from "@adonisjs/core/http";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import Collection from "#models/collection";
import Product from "#models/product";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { normalizeRules, ruleMatchCount, ruleProductIds } from "#services/merchandising/collection_rules";
import {
    applyCollectionWrite,
    collectionCounts,
    findCollection,
    listCollections,
} from "#services/merchandising/collection_service";
import { preloadDeals } from "#services/merchandising/deal_rules";
import { reorderSiblings, withReorderErrors } from "#services/reorder_service";
import { loadSampleFlags } from "#services/samples/sample_flags";
import { currentTenantId } from "#services/tenant_context";
import CollectionTransformer from "#transformers/collection_transformer";
import ProductTransformer from "#transformers/product_transformer";
import {
    adminCollectionCreateValidator,
    adminCollectionPreviewValidator,
    adminCollectionReorderValidator,
    adminCollectionUpdateValidator,
} from "#validators/admin/collection_validator";

/** How many products the rule preview returns next to its match count. */
const PREVIEW_LIMIT = 12;

/**
 * Admin CRUD over collections (Marketing → Collections): the list in drag-and-drop order, the editor
 * (manual items replaced in order through `product_ids`, or a rule set), and a live rule preview.
 * Every effective write is audited and busts the collection caches; a no-op write does neither.
 */
export default class AdminCollectionsController {
    async index(ctx: HttpContext) {
        const rows = await listCollections();
        const counts = await collectionCounts(rows);
        return {
            data: rows.map((row) => new CollectionTransformer(row, ctx.i18n.locale).forAdmin(counts.get(Number(row.id)) ?? 0)),
        };
    }

    async show(ctx: HttpContext) {
        return { data: await this.present(ctx, await this.findOrFail(ctx)) };
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminCollectionCreateValidator);
        const collection = new Collection();
        await applyCollectionWrite(ctx, collection, payload);
        await recordAudit({
            ctx,
            action: "collections.create",
            entityKind: "collection",
            entityId: collection.id,
            payload: { slug: collection.slug, type: collection.type },
        });
        await CacheInvalidation.collectionsChanged(currentTenantId());
        ctx.response.status(201);
        return { data: await this.present(ctx, (await findCollection(Number(collection.id)))!) };
    }

    /** Partial update; repeating the stored values writes nothing and records no audit row. */
    async update(ctx: HttpContext) {
        const collection = await this.findOrFail(ctx);
        const payload = await ctx.request.validateUsing(adminCollectionUpdateValidator);
        const changed = await applyCollectionWrite(ctx, collection, payload);
        if (changed) {
            await recordAudit({
                ctx,
                action: "collections.update",
                entityKind: "collection",
                entityId: collection.id,
                payload: { fields: Object.keys(payload) },
            });
            await CacheInvalidation.collectionsChanged(currentTenantId());
        }
        return { data: await this.present(ctx, (await findCollection(Number(collection.id)))!) };
    }

    async destroy(ctx: HttpContext) {
        const collection = await this.findOrFail(ctx);
        await collection.delete();
        await recordAudit({
            ctx,
            action: "collections.delete",
            entityKind: "collection",
            entityId: collection.id,
            payload: { slug: collection.slug },
        });
        await CacheInvalidation.collectionsChanged(currentTenantId());
        return ctx.response.status(204);
    }

    /** `POST /api/v1/admin/collections/reorder` — every collection, in its new order. */
    async reorder(ctx: HttpContext) {
        const { ids } = await ctx.request.validateUsing(adminCollectionReorderValidator);
        const { changed } = await withReorderErrors(ctx, () =>
            reorderSiblings({ model: Collection, attribute: "position", ids }),
        );
        if (changed) {
            await recordAudit({ ctx, action: "collections.reorder", entityKind: "collection", entityId: null, payload: { ids } });
            await CacheInvalidation.collectionsChanged(currentTenantId());
        }
        return this.index(ctx);
    }

    /** `POST /api/v1/admin/collections/preview` — how many products a rule set matches, and the first few. */
    async preview(ctx: HttpContext) {
        const { rules: raw } = await ctx.request.validateUsing(adminCollectionPreviewValidator);
        const rules = normalizeRules(raw);
        const [matched, ids] = await Promise.all([
            ruleMatchCount(rules),
            ruleProductIds({ ...rules, limit: Math.min(rules.limit, PREVIEW_LIMIT) }),
        ]);
        const products =
            ids.length === 0
                ? []
                : await Product.query()
                      .whereIn("id", ids)
                      .preload("translations")
                      .preload("images", (q) => q.preload("media"))
                      .preload("inventoryItems")
                      .preload("deals", preloadDeals);
        const rank = new Map(ids.map((id, index) => [id, index]));
        products.sort((a, b) => (rank.get(Number(a.id)) ?? 0) - (rank.get(Number(b.id)) ?? 0));
        await loadSampleFlags("product", products);
        return {
            data: {
                matched,
                count: Math.min(matched, rules.limit),
                products: products.map((product) => new ProductTransformer(product, ctx.i18n.locale).toObject()),
            },
        };
    }

    private async present(ctx: HttpContext, row: Collection) {
        const counts = await collectionCounts([row]);
        return new CollectionTransformer(row, ctx.i18n.locale).forAdmin(counts.get(Number(row.id)) ?? 0);
    }

    private async findOrFail(ctx: HttpContext): Promise<Collection> {
        const row = await findCollection(Number(ctx.params.id));
        if (!row) {
            throw new ResourceNotFoundException(ctx.i18n.t("messages.errors.collections.not_found", {}, "Collection not found"));
        }
        return row;
    }
}
