import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import Product from "#models/product";
import ProductAttributeTerm from "#models/product_attribute_term";
import { recordAudit } from "#services/admin_audit_log_service";
import { BudgetService, loadProductDeals, productEffectivePrice } from "#services/ai/budget_service";
import { GRANT_PRODUCT_BATCH_MAX, grantOf, refuseForGrant } from "#services/ai/field_refusals";
import { CacheInvalidation } from "#services/cache_invalidation";
import { productSummaries } from "#services/catalog/product_summaries";
import {
    defaultLowStockThreshold,
    isStockStatus,
    STOCK_STATUSES,
    whereLowStock,
    whereProductStockStatus,
} from "#services/catalog/stock_availability";
import {
    syncLinks,
    syncOrderedLinks,
    syncProductAttributeLinks,
    syncProductCustomAttributes,
    syncProductDownloads,
    syncProductImages,
    upsertTranslations,
    withTransaction,
} from "#services/catalog_writer";
import { assertProductRoom } from "#services/platform/plan_limits";
import { scheduleProductAlerts } from "#services/product_alerts";
import { SampleDataService } from "#services/samples/sample_data_service";
import { loadSampleFlags, sampleIds } from "#services/samples/sample_flags";
import { notSampleOrderSql } from "#services/samples/sample_kinds";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminProductsView } from "#table_views/admin/products";
import { collection, resource } from "#transformers/api_envelope";
import ProductTransformer, { type ProductTransformerOptions } from "#transformers/product_transformer";
import {
    batchProductsValidator,
    checkSlugValidator,
    createProductValidator,
    restoreProductsValidator,
    updateProductValidator,
} from "#validators/catalog/product_validator";

/**
 * The products list endpoint speaks the unified TableView grammar (`page` / `limit` / `sort[]` /
 * `filter[]` / `filterOr[]`) plus a handful of endpoint-specific extras (`q` for multi-column
 * free-text search, `category`/`brand`/`tag` for pivot filters the runtime doesn't auto-traverse,
 * `with_trashed`/`only_trashed` for soft-delete scope, `include=facet_counts` for the toolbar's
 * facet badges). Strict mode: any other top-level query key returns 422.
 *
 * `maxLimit` is raised to 500 (above the TableView default cap of 100) because the review
 * product-lookup (`useReviewProductLookup`) pulls the first 200 products in one shot to resolve
 * `#id → title` for the reviews table; that stopgap requests `limit=200`, which the default cap
 * would reject. Aligned with the catalog family's 500 ceiling.
 */
/**
 * Multi-select facet validator: accepts a comma-joined string or a repeated-key array and
 * normalises to a clean `string[]`. Mirrors the customers validator's `csvArray` so single +
 * multi values both pass strict mode. Run-time narrowing to ids / known statuses happens in the
 * controller via {@link csvNumbers} / {@link csvStrings}.
 */
const csvList = () =>
    vine.any().transform((value): string[] => {
        if (value === undefined || value === null || value === "") return [];
        const arr = Array.isArray(value) ? value : String(value).split(",");
        return arr.map((v) => String(v).trim()).filter((v) => v.length > 0);
    });

const adminProductsListTableViewValidator = adminProductsView.compileStrict({
    maxLimit: 500,
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
        /** Pivot + inventory facets accept multi-select either comma-joined (`"5,8"`) or as a
         *  repeated key — Adonis' qs parser hands the comma form back as an array, so accept both
         *  via {@link csvList}; the controller splits + `whereIn`s. */
        category: csvList().optional(),
        tag: csvList().optional(),
        brand: csvList().optional(),
        type: vine.string().trim().maxLength(40).optional(),
        status: vine.string().trim().maxLength(40).optional(),
        stock_status: csvList().optional(),
        stock_level: vine.enum(["instock", "low", "outofstock"] as const).optional(),
        favorites: vine.boolean().optional(),
        catalog_visibility: vine.enum(["visible", "catalog", "search", "hidden"] as const).optional(),
        featured: vine.boolean().optional(),
        on_sale: vine.boolean().optional(),
        has_image: vine.boolean().optional(),
        with_trashed: vine.boolean().optional(),
        only_trashed: vine.boolean().optional(),
        created_from: vine.string().trim().maxLength(40).optional(),
        created_to: vine.string().trim().maxLength(40).optional(),
        ids: vine.string().trim().maxLength(2000).optional(),
        include: vine.string().trim().maxLength(120).optional(),
        /**
         * `summary`: rows carry only what a picker, the command palette or a collection editor shows
         * (name and slug per locale, thumbnail, SKU, prices, status, stock status), read in one
         * statement for the page instead of six relation preloads.
         */
        view: vine.enum(["summary"] as const).optional(),
        /** With `include=facet_counts`: only these facets (CSV of {@link FACET_COUNT_KEYS}); all when absent. */
        facets: csvList().optional(),
    },
});

const PRODUCT_TRANSLATION_FIELDS = [
    "name",
    "slug",
    "description",
    "short_description",
    "purchase_note",
    "external_button_text",
] as const;

/**
 * Translation columns a write touches: the base set, plus `key_features` / `warranty` only when
 * every inbound row carries the key — an editor that doesn't send them keeps the stored values.
 */
function productTranslationFields(rows: ReadonlyArray<Record<string, unknown>> | undefined): string[] {
    const fields: string[] = [...PRODUCT_TRANSLATION_FIELDS];
    for (const optional of ["key_features", "warranty"]) {
        if (rows && rows.length > 0 && rows.every((row) => row[optional] !== undefined)) fields.push(optional);
    }
    return fields;
}

const FACET_COUNT_KEYS = ["type", "stock_status", "category", "brand", "tag", "catalog_visibility"] as const;

/** Orders whose line items still pin a real product reference for the "in use" force-delete guard. */
const ACTIVE_ORDER_STATUSES = ["pending", "on_hold", "processing", "completed"] as const;

export default class AdminProductsController {
    /**
     * `GET /api/v1/admin/products` — paginated admin list.
     *
     * Filter params (all optional, all server-side AND-composed):
     * - `status`, `type`, `catalog_visibility` — discrete facet keywords
     * - `category`, `tag`, `brand` — pivot-table whereIn filters (controller-side)
     * - `with_trashed=1` / `only_trashed=1` — soft-delete inclusion
     * - `on_sale=1` — schedule-aware on-sale predicate
     * - `has_image=1` — at least one row in product_images
     * - `created_from`, `created_to` — ISO date-only inclusive bounds
     * - `stock_status` — product-level availability (`products.stock_status`, derived by the database
     *   from the inventory rows: any row in stock → instock, else any on backorder → onbackorder,
     *   else outofstock), multi-select; each product is in exactly one bucket
     * - `stock_level=low` — products with a low-stock row; `instock` / `outofstock` are aliases of
     *   `stock_status` kept for old links
     * - `featured=1` — featured-only
     * - `q=<needle>` — ILIKE on product_translations.name OR products.sku
     * - `ids=<csv>` — id whitelist (used by "export selected" + facet count callers)
     * - `include=facet_counts` — adds a `facets` block to the response envelope (`facets=<csv>`
     *   narrows it to the listed facet keys)
     *
     * Sort is the TableView `sort[]=field:dir` grammar; `name` and `stock_quantity` use the
     * view's `sortRaw` hook to target joined-subquery ORDER BYs.
     */
    /**
     * The `view=summary` list: the same filters, sort and pagination as {@link index}, with no
     * relation preloads; each row's names, slugs and thumbnail come from `productSummaries` (one
     * statement for the page). About 15 KB for 20 rows instead of about 300 KB.
     */
    private async summaryIndex(
        ctx: HttpContext,
        parsed: Awaited<ReturnType<typeof adminProductsListTableViewValidator.validate>>,
    ) {
        const query = Product.query();
        this.applyListFilters(query, ctx.request, await defaultLowStockThreshold());
        if (truthy(ctx.request.input("favorites"))) {
            const userId = ctx.auth.user?.id;
            if (userId === undefined) query.whereRaw("1 = 0");
            else
                query.whereIn("id", (sub) => sub.select("product_id").from("product_favorites").where("user_id", Number(userId)));
        }
        const { data: rows, meta } = await adminProductsView.run<Product>(query, parsed);
        const summaries = await productSummaries(rows.map((row) => Number(row.id)));
        for (const row of rows) row.$extras.summary = summaries.get(Number(row.id)) ?? null;
        await loadSampleFlags("product", rows);
        const { data } = await collection<unknown>(
            ProductTransformer.transform(rows, ctx.i18n.locale, {}).useVariant("forAdminSummary"),
        );
        return { data, meta };
    }

    async index(ctx: HttpContext) {
        const { request } = ctx;
        /** Parse the TableView portion (page/limit/filter[]/filterOr[]/sort[]). Bespoke
         * predicates live below in applyListFilters (pivot joins for category/brand/tag, the
         * multi-column `q` ILIKE, soft-delete scope, stock-level aggregate). */
        const qs = request.qs();
        const parsed = await adminProductsListTableViewValidator.validate(qs);
        if (parsed.view === "summary") return this.summaryIndex(ctx, parsed);

        const query = Product.query()
            .preload("translations")
            .preload("images", (q) => q.preload("media"))
            .preload("categories", (q) => q.preload("translations"))
            .preload("tags", (q) => q.preload("translations"))
            .preload("brands", (q) => q.preload("translations"))
            .preload("inventoryItems");
        const lowStockThreshold = await defaultLowStockThreshold();
        this.applyListFilters(query, request, lowStockThreshold);

        /** Favourites is per-admin-user, so it needs `ctx.auth` (which applyListFilters — shared
         * with the user-agnostic facet-count subqueries — doesn't get). Narrow to the current
         * operator's starred products via the `product_favorites` pivot. */
        const currentUserId = ctx.auth.user?.id === undefined ? undefined : Number(ctx.auth.user.id);
        if (truthy(request.input("favorites"))) {
            if (currentUserId === undefined) {
                query.whereRaw("1 = 0");
            } else {
                query.whereIn("id", (sub) => sub.select("product_id").from("product_favorites").where("user_id", currentUserId));
            }
        }

        const { data: rows, meta } = await adminProductsView.run<Product>(query, parsed);
        await loadSampleFlags("product", rows);
        const transformerOptions = await this.transformerOptions();
        transformerOptions.favoriteProductIds = await this.loadFavoriteProductIds(
            currentUserId,
            rows.map((r) => Number(r.id)),
        );
        const { data } = await collection<unknown>(
            ProductTransformer.transform(rows, ctx.i18n.locale, transformerOptions).useVariant("forAdmin"),
        );
        const envelope: { data: unknown[]; meta: typeof meta; facets?: Record<string, Record<string, number>> } = {
            data,
            meta,
        };

        const includes = String(request.input("include", ""))
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        if (includes.includes("facet_counts")) {
            envelope.facets = await this.computeFacetCounts(request, lowStockThreshold, parsed.facets ?? []);
        }

        return envelope;
    }

    /**
     * Filter pipeline split out so the same predicates can be re-applied to facet-count
     * subqueries with one facet removed at a time. Mutates `query`.
     */
    private applyListFilters(
        query: ReturnType<typeof Product.query>,
        request: HttpContext["request"],
        lowStockThreshold: number,
        skipFacet?: (typeof FACET_COUNT_KEYS)[number],
    ) {
        const withTrashed = truthy(request.input("with_trashed"));
        const onlyTrashed = truthy(request.input("only_trashed"));
        if (onlyTrashed) {
            query.whereNotNull("deleted_at");
        } else if (!withTrashed) {
            query.whereNull("deleted_at");
        }

        if (skipFacet !== "type" && request.input("type")) {
            query.where("type", String(request.input("type")));
        }
        if (request.input("status")) query.where("status", String(request.input("status")));
        if (skipFacet !== "catalog_visibility" && request.input("catalog_visibility")) {
            query.where("catalog_visibility", String(request.input("catalog_visibility")));
        }
        if (request.input("featured")) query.where("featured", true);

        if (skipFacet !== "category") {
            const categoryIds = csvNumbers(request.input("category"));
            if (categoryIds.length > 0) {
                query.whereIn("id", (sub) =>
                    sub.select("product_id").from("product_category_links").whereIn("category_id", categoryIds),
                );
            }
        }
        if (skipFacet !== "tag") {
            const tagIds = csvNumbers(request.input("tag"));
            if (tagIds.length > 0) {
                query.whereIn("id", (sub) => sub.select("product_id").from("product_tag_links").whereIn("tag_id", tagIds));
            }
        }
        if (skipFacet !== "brand") {
            const brandIds = csvNumbers(request.input("brand"));
            if (brandIds.length > 0) {
                query.whereIn("id", (sub) => sub.select("product_id").from("product_brand_links").whereIn("brand_id", brandIds));
            }
        }

        if (request.input("on_sale")) {
            const now = DateTime.utc().toSQL();
            query.whereNotNull("sale_price").where((scope) => {
                scope
                    .where((s) => s.whereNull("sale_starts_at").orWhere("sale_starts_at", "<=", now!))
                    .andWhere((s) => s.whereNull("sale_ends_at").orWhere("sale_ends_at", ">=", now!));
            });
        }

        if (request.input("has_image")) {
            query.whereIn("id", (sub) => sub.select("product_id").from("product_images"));
        }

        const createdFrom = request.input("created_from");
        const createdTo = request.input("created_to");
        if (createdFrom) query.where("created_at", ">=", String(createdFrom));
        if (createdTo) query.where("created_at", "<=", `${String(createdTo)} 23:59:59.999`);

        if (skipFacet !== "stock_status") {
            whereProductStockStatus(query, csvStrings(request.input("stock_status")).filter(isStockStatus));
        }

        const stockLevel = request.input("stock_level");
        if (stockLevel === "low") {
            whereLowStock(query, lowStockThreshold);
        } else if (stockLevel === "instock" || stockLevel === "outofstock") {
            whereProductStockStatus(query, [stockLevel]);
        }

        const ids = String(request.input("ids", "")).trim();
        if (ids.length > 0) {
            const list = ids
                .split(",")
                .map((s) => Number(s.trim()))
                .filter((n) => Number.isFinite(n) && n > 0);
            if (list.length > 0) query.whereIn("id", list);
        }

        const q = request.input("q");
        if (q) {
            const needle = `%${String(q)}%`;
            query.where((scope) => {
                scope
                    .whereIn("id", (sub) => sub.select("product_id").from("product_translations").whereILike("name", needle))
                    .orWhereILike("sku", needle);
            });
        }
    }

    private async computeFacetCounts(
        request: HttpContext["request"],
        lowStockThreshold: number,
        only: readonly string[],
    ): Promise<Record<string, Record<string, number>>> {
        const result: Record<string, Record<string, number>> = {};
        for (const facet of FACET_COUNT_KEYS) {
            if (only.length > 0 && !only.includes(facet)) continue;
            const sub = Product.query();
            this.applyListFilters(sub, request, lowStockThreshold, facet);
            const rows = await this.facetCountRows(facet, sub);
            const bucket: Record<string, number> = {};
            /** Stock statuses are a closed set: every bucket is present, so the counts add up to the total. */
            if (facet === "stock_status") for (const status of STOCK_STATUSES) bucket[status] = 0;
            for (const row of rows) {
                bucket[String(row.key)] = Number(row.count);
            }
            result[facet] = bucket;
        }
        return result;
    }

    private async facetCountRows(
        facet: (typeof FACET_COUNT_KEYS)[number],
        sub: ReturnType<typeof Product.query>,
    ): Promise<Array<{ key: string | number; count: number }>> {
        const subSql = sub.knexQuery.select("products.id").toString();
        if (facet === "type") {
            return await currentTrx()
                .from("products")
                .whereIn("id", db.raw(`(${subSql})`))
                .groupBy("type")
                .select(db.raw("type as key"), db.raw("COUNT(*)::int as count"));
        }
        if (facet === "stock_status") {
            return await currentTrx()
                .from("products")
                .whereIn("id", db.raw(`(${subSql})`))
                .groupBy("stock_status")
                .select(db.raw("stock_status as key"), db.raw("COUNT(*)::int as count"));
        }
        if (facet === "catalog_visibility") {
            return await currentTrx()
                .from("products")
                .whereIn("id", db.raw(`(${subSql})`))
                .groupBy("catalog_visibility")
                .select(db.raw("catalog_visibility as key"), db.raw("COUNT(*)::int as count"));
        }
        if (facet === "category") {
            return await currentTrx()
                .from("product_category_links")
                .whereIn("product_id", db.raw(`(${subSql})`))
                .groupBy("category_id")
                .select(db.raw("category_id as key"), db.raw("COUNT(DISTINCT product_id)::int as count"));
        }
        if (facet === "tag") {
            return await currentTrx()
                .from("product_tag_links")
                .whereIn("product_id", db.raw(`(${subSql})`))
                .groupBy("tag_id")
                .select(db.raw("tag_id as key"), db.raw("COUNT(DISTINCT product_id)::int as count"));
        }
        return await currentTrx()
            .from("product_brand_links")
            .whereIn("product_id", db.raw(`(${subSql})`))
            .groupBy("brand_id")
            .select(db.raw("brand_id as key"), db.raw("COUNT(DISTINCT product_id)::int as count"));
    }

    /**
     * `GET /api/v1/admin/products/counts` — status tab counts under the active filter set
     * (minus the status filter itself). Returns `any`, `publish`, `draft`, `pending`, `private`, `trash`.
     */
    async counts(ctx: HttpContext) {
        const { request } = ctx;
        const totals: Record<string, number> = { any: 0, publish: 0, draft: 0, pending: 0, private: 0, trash: 0 };

        const lowStockThreshold = await defaultLowStockThreshold();
        const baseAny = Product.query();
        this.applyListFilters(baseAny, request, lowStockThreshold);
        totals.any = await this.countQuery(baseAny);

        for (const status of ["publish", "draft", "pending", "private"] as const) {
            const q = Product.query();
            this.applyListFilters(q, request, lowStockThreshold);
            q.where("status", status);
            totals[status] = await this.countQuery(q);
        }

        /** The trash tab keeps the list's scope (one category, brand or tag), not its other filters. */
        const trashQ = Product.query().whereNotNull("deleted_at");
        for (const [param, table, column] of [
            ["category", "product_category_links", "category_id"],
            ["tag", "product_tag_links", "tag_id"],
            ["brand", "product_brand_links", "brand_id"],
        ] as const) {
            const ids = csvNumbers(request.input(param));
            if (ids.length > 0) trashQ.whereIn("id", (sub) => sub.select("product_id").from(table).whereIn(column, ids));
        }
        totals.trash = await this.countQuery(trashQ);

        return { data: totals };
    }

    private async countQuery(query: ReturnType<typeof Product.query>): Promise<number> {
        const rows = await query.count("* as total");
        const first = rows[0] as Product & { $extras?: { total?: string | number } };
        return Number(first?.$extras?.total ?? 0);
    }

    async show(ctx: HttpContext) {
        const product = await this.reload(ctx.params.id);
        if (!product) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }
        return resource(
            ProductTransformer.transform(product, ctx.i18n.locale, await this.transformerOptions()).useVariant("forAdmin"),
        );
    }

    /**
     * `GET /admin/products/check-slug?slug=…&locale=…&excludeId=…` — debounced async uniqueness
     * check the detail page hits on blur. The slug column lives on `product_translations`, so we
     * scope by `locale`. `excludeId` lets the edit view skip its own row.
     */
    async checkSlug(ctx: HttpContext) {
        const params = await checkSlugValidator.validate(ctx.request.qs());
        const query = currentTrx()
            .from("product_translations")
            .where("locale", params.locale)
            .whereRaw("LOWER(slug) = ?", [params.slug.toLowerCase()]);
        if (params.excludeId !== undefined) {
            query.whereNot("product_id", params.excludeId);
        }
        const row = await query.select("product_id").first();
        return { data: { available: !row } };
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createProductValidator);
        await this.assertLinkedProductsExist(payload.upsell_ids, payload.cross_sell_ids, payload.grouped_member_ids);
        await this.assertAttributeLinkTermsBelong(payload.attribute_links);
        await assertProductRoom(Number(currentTenantId()));
        const product = await withTransaction(async (trx) => {
            const row = new Product();
            row.useTransaction(trx);
            assignProductFields(row, payload);
            await row.save();
            await upsertTranslations(
                trx,
                "product_translations",
                "product_id",
                row.id,
                payload.translations as never,
                productTranslationFields(payload.translations) as never,
            );
            await syncLinks(trx, "product_category_links", "product_id", row.id, "category_id", payload.category_ids);
            await syncLinks(trx, "product_tag_links", "product_id", row.id, "tag_id", payload.tag_ids);
            await syncLinks(trx, "product_brand_links", "product_id", row.id, "brand_id", payload.brand_ids);
            await syncProductImages(trx, row.id, payload.image_media_ids);
            await syncOrderedLinks(trx, "product_upsells", "product_id", row.id, "related_product_id", payload.upsell_ids);
            await syncOrderedLinks(
                trx,
                "product_cross_sells",
                "product_id",
                row.id,
                "related_product_id",
                payload.cross_sell_ids,
            );
            await syncOrderedLinks(
                trx,
                "product_group_members",
                "group_product_id",
                row.id,
                "member_product_id",
                payload.grouped_member_ids,
            );
            await syncProductDownloads(trx, row.id, payload.downloads);
            await syncProductAttributeLinks(trx, row.id, payload.attribute_links);
            await syncProductCustomAttributes(trx, row.id, payload.custom_attributes);
            return row;
        });
        await BudgetService.touchProducts(grantOf(ctx), [Number(product.id)]);
        await recordAudit({ ctx, action: "product.create", entityKind: "product", entityId: Number(product.id) });
        const reloaded = await this.reload(product.id);
        await CacheInvalidation.productChanged(currentTenantId(), product.id);
        ctx.response.status(201);
        return resource(
            ProductTransformer.transform(reloaded!, ctx.i18n.locale, await this.transformerOptions()).useVariant("forAdmin"),
        );
    }

    async update(ctx: HttpContext) {
        const product = await Product.query().where("id", ctx.params.id).first();
        if (!product) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }
        const conflict = this.assertIfMatch(ctx, product);
        if (conflict) return conflict;
        const payload = await ctx.request.validateUsing(updateProductValidator);
        await this.assertLinkedProductsExist(payload.upsell_ids, payload.cross_sell_ids, payload.grouped_member_ids);
        await this.assertAttributeLinkTermsBelong(payload.attribute_links);
        const linkedTouched =
            payload.upsell_ids !== undefined || payload.cross_sell_ids !== undefined || payload.grouped_member_ids !== undefined;
        const downloadsTouched = payload.downloads !== undefined;
        const attributesTouched = payload.attribute_links !== undefined || payload.custom_attributes !== undefined;
        const mcp = grantOf(ctx);
        await BudgetService.touchProducts(mcp, [Number(product.id)]);
        if (mcp) await loadProductDeals(product);
        const priceBefore = mcp ? productEffectivePrice(product) : null;
        await withTransaction(async (trx) => {
            product.useTransaction(trx);
            assignProductFields(product, payload);
            if (mcp) {
                await BudgetService.checkPriceChange(mcp, {
                    kind: "product",
                    id: Number(product.id),
                    before: priceBefore,
                    after: productEffectivePrice(product),
                });
            }
            await product.save();
            if (payload.translations) {
                await upsertTranslations(
                    trx,
                    "product_translations",
                    "product_id",
                    product.id,
                    payload.translations as never,
                    productTranslationFields(payload.translations) as never,
                );
            }
            await syncLinks(trx, "product_category_links", "product_id", product.id, "category_id", payload.category_ids);
            await syncLinks(trx, "product_tag_links", "product_id", product.id, "tag_id", payload.tag_ids);
            await syncLinks(trx, "product_brand_links", "product_id", product.id, "brand_id", payload.brand_ids);
            await syncProductImages(trx, product.id, payload.image_media_ids);
            await syncOrderedLinks(trx, "product_upsells", "product_id", product.id, "related_product_id", payload.upsell_ids);
            await syncOrderedLinks(
                trx,
                "product_cross_sells",
                "product_id",
                product.id,
                "related_product_id",
                payload.cross_sell_ids,
            );
            await syncOrderedLinks(
                trx,
                "product_group_members",
                "group_product_id",
                product.id,
                "member_product_id",
                payload.grouped_member_ids,
            );
            await syncProductDownloads(trx, product.id, payload.downloads);
            await syncProductAttributeLinks(trx, product.id, payload.attribute_links);
            await syncProductCustomAttributes(trx, product.id, payload.custom_attributes);
            await SampleDataService.adoptEdited("product", [product.id]);
        });
        const reloaded = await this.reload(product.id);
        await CacheInvalidation.productChanged(currentTenantId(), product.id);
        /** A price or sale-window edit may satisfy waiting price-drop alerts (checked after commit). */
        await scheduleProductAlerts([product.id]);
        await recordAudit({
            ctx,
            action: "product.update",
            entityKind: "product",
            entityId: Number(product.id),
            payload: { fields: Object.keys(payload) },
        });
        if (attributesTouched) {
            await recordAudit({
                ctx,
                action: "product.attribute_links.update",
                entityKind: "product",
                entityId: Number(product.id),
            });
        }
        if (linkedTouched) {
            await recordAudit({
                ctx,
                action: "product.linked_products.update",
                entityKind: "product",
                entityId: Number(product.id),
            });
        }
        if (downloadsTouched) {
            await recordAudit({
                ctx,
                action: "product.downloads.update",
                entityKind: "product",
                entityId: Number(product.id),
            });
        }
        return resource(
            ProductTransformer.transform(reloaded!, ctx.i18n.locale, await this.transformerOptions()).useVariant("forAdmin"),
        );
    }

    /**
     * Optimistic concurrency check: when the caller supplies an `If-Match` header containing the
     * `updated_at` value they originally fetched, refuse the write with 409 if the row has
     * changed since. Empty / missing header => no check (back-compat for callers that haven't
     * adopted the contract yet). Returns the 409 response when the check fails, else null.
     */
    private assertIfMatch(ctx: HttpContext, product: Product): unknown {
        const header = ctx.request.header("if-match");
        if (!header) return null;
        const current = product.updatedAt?.toISO();
        if (!current) return null;
        if (header === current) return null;
        return ctx.response.status(409).json({
            errors: [{ message: "product_changed_since_fetch", code: "product_concurrent_edit" }],
            data: {
                id: Number(product.id),
                updated_at: current,
            },
        });
    }

    /**
     * Linked-product ids must reference real, non-trashed products. The validator only checks
     * shape (numbers); we check existence here so the error returns 422 instead of crashing on
     * the FK constraint mid-transaction.
     */
    private async assertLinkedProductsExist(
        upsellIds?: number[],
        crossSellIds?: number[],
        groupedMemberIds?: number[],
    ): Promise<void> {
        const all = [...(upsellIds ?? []), ...(crossSellIds ?? []), ...(groupedMemberIds ?? [])];
        if (all.length === 0) return;
        const unique = Array.from(new Set(all));
        const rows = await Product.query().whereIn("id", unique).whereNull("deleted_at").select("id");
        const found = new Set(rows.map((r) => Number(r.id)));
        const missing = unique.filter((id) => !found.has(id));
        if (missing.length > 0) {
            throw new BusinessRuleException("linked_product_not_found", "linked_product_exists", {
                field: "linked_products",
                missing_ids: missing,
            });
        }
    }

    /**
     * Every `term_id` inside an attribute_link must belong to that link's `attribute_id`. The
     * validator only checks shape; this check guards against cross-attribute term ids planted
     * by a malicious client (or a buggy admin UI). Throws 422 with the offending pairs.
     */
    private async assertAttributeLinkTermsBelong(
        links: { attribute_id: number; term_ids: number[] }[] | undefined,
    ): Promise<void> {
        if (links === undefined || links.length === 0) return;
        const termIds = Array.from(new Set(links.flatMap((l) => l.term_ids)));
        if (termIds.length === 0) return;
        const rows = await ProductAttributeTerm.query().whereIn("id", termIds).select("id", "attribute_id");
        const termAttribute = new Map(rows.map((r) => [Number(r.id), Number(r.attributeId)]));
        const mismatched: { attribute_id: number; term_id: number }[] = [];
        for (const link of links) {
            for (const termId of link.term_ids) {
                const owner = termAttribute.get(termId);
                if (owner === undefined || owner !== link.attribute_id) {
                    mismatched.push({ attribute_id: link.attribute_id, term_id: termId });
                }
            }
        }
        if (mismatched.length > 0) {
            throw new BusinessRuleException("attribute_term_attribute_mismatch", "attribute_link_terms_belong", {
                field: "attribute_links",
                mismatched,
            });
        }
    }

    /**
     * `DELETE /api/v1/admin/products/:id` — soft-delete by default. With `?force=1` hard-deletes
     * after verifying no active orders still reference the product. Active orders are anything not
     * in {cancelled, refunded, failed, draft}. A grant only ever trashes (`docs/mcp.md` §4.9.5):
     * `force` in the query or the body, whatever its value, is refused before anything runs.
     */
    async destroy(ctx: HttpContext) {
        const rawForce = ctx.request.input("force", ctx.request.qs().force);
        if (rawForce !== undefined) refuseForGrant(ctx, "force", "permanent_delete");
        const force = String(rawForce ?? "") === "1";
        const product = await Product.query().where("id", ctx.params.id).first();
        if (!product) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }
        await BudgetService.consumeTrash(grantOf(ctx));
        if (force) {
            const conflict = await this.assertNotInActiveOrders(Number(product.id));
            if (conflict) {
                return ctx.response.status(409).json({ errors: [{ message: conflict, code: "product_in_use" }] });
            }
            await SampleDataService.deletingRelated(Number(product.id), () => product.delete());
            await recordAudit({
                ctx,
                action: "product.force_delete",
                entityKind: "product",
                entityId: Number(product.id),
            });
        } else {
            product.deletedAt = DateTime.utc();
            await product.save();
            await recordAudit({
                ctx,
                action: "product.trash",
                entityKind: "product",
                entityId: Number(product.id),
            });
        }
        await CacheInvalidation.productChanged(currentTenantId(), product.id);
        await this.refreshStarterHome([Number(product.id)]);
        return ctx.response.status(204);
    }

    /** `POST /api/v1/admin/products/:id/restore` — un-trash a single product. */
    async restore(ctx: HttpContext) {
        const product = await Product.query().where("id", ctx.params.id).whereNotNull("deleted_at").first();
        if (!product) {
            return ctx.response.status(404).json({ error: "product_not_found_or_not_trashed" });
        }
        await assertProductRoom(Number(currentTenantId()));
        product.deletedAt = null;
        await product.save();
        await recordAudit({
            ctx,
            action: "product.restore",
            entityKind: "product",
            entityId: Number(product.id),
        });
        await CacheInvalidation.productChanged(currentTenantId(), product.id);
        await this.refreshStarterHome([Number(product.id)]);
        const reloaded = await this.reload(product.id);
        return resource(
            ProductTransformer.transform(reloaded!, ctx.i18n.locale, await this.transformerOptions()).useVariant("forAdmin"),
        );
    }

    /** `POST /api/v1/admin/products/restore` — bulk restore. */
    async restoreBatch(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(restoreProductsValidator);
        const trashed = await Product.query().whereIn("id", payload.ids).whereNotNull("deleted_at").select("id");
        await assertProductRoom(Number(currentTenantId()), trashed.length);
        const restoredIds: number[] = [];
        await withTransaction(async (trx) => {
            for (const id of payload.ids) {
                const row = await Product.query({ client: trx }).where("id", id).whereNotNull("deleted_at").first();
                if (!row) continue;
                row.useTransaction(trx);
                row.deletedAt = null;
                await row.save();
                restoredIds.push(Number(row.id));
            }
        });
        for (const id of restoredIds) {
            await recordAudit({ ctx, action: "product.restore", entityKind: "product", entityId: id });
        }
        await CacheInvalidation.productsChanged(currentTenantId(), restoredIds);
        await this.refreshStarterHome(restoredIds);
        return { data: { restored: restoredIds } };
    }

    /** The starter home depends on whether any sample product is on show, so it is rebuilt when one leaves or returns. */
    private async refreshStarterHome(ids: number[]): Promise<void> {
        if ((await sampleIds("product", ids)).size > 0) await CacheInvalidation.refsChanged(currentTenantId());
    }

    /**
     * Returns a translated reason string when force-delete is blocked, otherwise null.
     * Pragmatic check: order_line_items has ON DELETE SET NULL, but we still want to keep
     * the live link so the order detail can deep-link back to the product. Refuse if the
     * line item is on an order whose status is in the active set.
     */
    private async assertNotInActiveOrders(productId: number): Promise<string | null> {
        const count = await currentTrx()
            .from("order_line_items")
            // oxlint-disable-next-line raayti/orders-listed-scope -- a deletion guard: a product someone is paying for right now must stay
            .innerJoin("orders", "orders.id", "order_line_items.order_id")
            .where("order_line_items.product_id", productId)
            .whereIn("orders.status", ACTIVE_ORDER_STATUSES as unknown as string[])
            .whereRaw(notSampleOrderSql("orders"))
            .count("* as count");
        const n = Number((count[0] as { count: string }).count ?? 0);
        if (n === 0) return null;
        return "product_in_use_by_active_orders";
    }

    /** `POST /admin/products/:id/duplicate` — deep copy of translations + images. */
    async duplicate(ctx: HttpContext) {
        const source = await Product.query().where("id", ctx.params.id).preload("translations").preload("images").first();
        if (!source) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }
        await assertProductRoom(Number(currentTenantId()));
        const copy = await withTransaction(async (trx) => {
            const row = new Product();
            row.useTransaction(trx);
            row.type = source.type;
            row.sku = null;
            row.status = "draft";
            row.catalogVisibility = source.catalogVisibility;
            row.featured = false;
            row.virtual = source.virtual;
            row.downloadable = source.downloadable;
            row.regularPrice = source.regularPrice;
            row.salePrice = null;
            row.taxClassId = source.taxClassId;
            row.taxStatus = source.taxStatus;
            row.shippingClassId = source.shippingClassId;
            row.weightGrams = source.weightGrams;
            row.lengthMm = source.lengthMm;
            row.widthMm = source.widthMm;
            row.heightMm = source.heightMm;
            row.soldIndividually = source.soldIndividually;
            row.reviewsAllowed = source.reviewsAllowed;
            row.externalUrl = source.externalUrl;
            row.menuOrder = source.menuOrder;
            row.attributes = source.attributes;
            await row.save();
            const translationRows = source.translations.map((t) => ({
                locale: t.locale,
                name: `${t.name} (Copy)`,
                slug: `${t.slug}-copy-${row.id}`,
                description: t.description,
                short_description: t.shortDescription,
                purchase_note: t.purchaseNote,
                external_button_text: t.externalButtonText,
                key_features: Array.isArray(t.keyFeatures) ? (t.keyFeatures as string[]) : null,
                warranty: t.warranty,
            }));
            await upsertTranslations(
                trx,
                "product_translations",
                "product_id",
                row.id,
                translationRows as never,
                [...PRODUCT_TRANSLATION_FIELDS, "key_features", "warranty"] as never,
            );
            const mediaIds = source.images
                .slice()
                .sort((a, b) => a.position - b.position)
                .map((img) => Number(img.mediaId));
            await syncProductImages(trx, row.id, mediaIds);
            return row;
        });
        const reloaded = await this.reload(copy.id);
        await CacheInvalidation.productChanged(currentTenantId(), copy.id);
        ctx.response.status(201);
        return resource(
            ProductTransformer.transform(reloaded!, ctx.i18n.locale, await this.transformerOptions()).useVariant("forAdmin"),
        );
    }

    /**
     * `POST /admin/products/batch` — atomic `{create, update, delete}` batch operation.
     * The `delete` entries support `{ id, force?: true }` for hard-delete; bare numbers still
     * trash the row (back-compat).
     */
    async batch(ctx: HttpContext) {
        assertGrantBatch(ctx);
        const payload = await ctx.request.validateUsing(batchProductsValidator);
        const mcp = grantOf(ctx);
        const createdIds: number[] = [];
        const updatedIds: number[] = [];
        const deletedIds: number[] = [];
        const forceDeletedIds: number[] = [];
        const skippedForceIds: number[] = [];
        await assertProductRoom(Number(currentTenantId()), payload.create?.length ?? 0);
        await withTransaction(async (trx) => {
            for (const body of payload.create ?? []) {
                const validated = await createProductValidator.validate(body);
                const row = new Product();
                row.useTransaction(trx);
                assignProductFields(row, validated);
                await row.save();
                await upsertTranslations(
                    trx,
                    "product_translations",
                    "product_id",
                    row.id,
                    validated.translations as never,
                    productTranslationFields(validated.translations) as never,
                );
                await syncLinks(trx, "product_category_links", "product_id", row.id, "category_id", validated.category_ids);
                await syncLinks(trx, "product_tag_links", "product_id", row.id, "tag_id", validated.tag_ids);
                await syncLinks(trx, "product_brand_links", "product_id", row.id, "brand_id", validated.brand_ids);
                await syncProductImages(trx, row.id, validated.image_media_ids);
                createdIds.push(Number(row.id));
            }
            for (const body of payload.update ?? []) {
                const validated = await updateProductValidator.validate(body);
                const row = await Product.query({ client: trx })
                    .where("id", (body as { id: number }).id)
                    .first();
                if (!row) continue;
                if (mcp) await loadProductDeals(row);
                const priceBefore = mcp ? productEffectivePrice(row) : null;
                assignProductFields(row, validated);
                if (mcp) {
                    await BudgetService.checkPriceChange(mcp, {
                        kind: "product",
                        id: Number(row.id),
                        before: priceBefore,
                        after: productEffectivePrice(row),
                    });
                }
                await row.save();
                if (validated.translations) {
                    await upsertTranslations(
                        trx,
                        "product_translations",
                        "product_id",
                        row.id,
                        validated.translations as never,
                        productTranslationFields(validated.translations) as never,
                    );
                }
                await syncLinks(trx, "product_category_links", "product_id", row.id, "category_id", validated.category_ids);
                await syncLinks(trx, "product_tag_links", "product_id", row.id, "tag_id", validated.tag_ids);
                await syncLinks(trx, "product_brand_links", "product_id", row.id, "brand_id", validated.brand_ids);
                await syncProductImages(trx, row.id, validated.image_media_ids);
                updatedIds.push(Number(row.id));
            }
            await SampleDataService.adoptEdited("product", updatedIds);
            for (const entry of payload.delete ?? []) {
                const id = typeof entry === "number" ? entry : Number((entry as { id: number }).id);
                const force = typeof entry === "object" && entry !== null && (entry as { force?: boolean }).force === true;
                if (!Number.isFinite(id) || id <= 0) continue;
                await BudgetService.consumeTrash(mcp);
                if (force) {
                    const conflict = await this.assertNotInActiveOrders(id);
                    if (conflict) {
                        skippedForceIds.push(id);
                        continue;
                    }
                    await Product.query({ client: trx }).where("id", id).delete();
                    forceDeletedIds.push(id);
                } else {
                    await Product.query({ client: trx })
                        .where("id", id)
                        .whereNull("deleted_at")
                        .update({ deleted_at: DateTime.utc().toSQL() });
                    deletedIds.push(id);
                }
            }
        });
        await CacheInvalidation.productsChanged(currentTenantId(), [
            ...createdIds,
            ...updatedIds,
            ...deletedIds,
            ...forceDeletedIds,
        ]);
        await this.refreshStarterHome([...deletedIds, ...forceDeletedIds]);
        await scheduleProductAlerts(updatedIds);
        /** One audit row per item (`docs/mcp.md` §4.9.6). */
        const audited: Array<[string, number[]]> = [
            ["product.create", createdIds],
            ["product.update", updatedIds],
            ["product.trash", deletedIds],
            ["product.force_delete", forceDeletedIds],
        ];
        for (const [action, ids] of audited) {
            for (const id of ids)
                await recordAudit({ ctx, action, entityKind: "product", entityId: id, payload: { batch: true } });
        }
        return {
            data: {
                created: createdIds,
                updated: updatedIds,
                deleted: deletedIds,
                force_deleted: forceDeletedIds,
                skipped_force: skippedForceIds,
            },
        };
    }

    /**
     * `PUT /api/v1/admin/products/:id/favorite` — star the product for the current admin.
     * Idempotent: a second PUT is a no-op (the `(user_id, product_id)` PK absorbs the conflict).
     */
    async favorite(ctx: HttpContext) {
        const productId = Number(ctx.params.id);
        const product = await Product.query().where("id", productId).whereNull("deleted_at").first();
        if (!product) {
            return ctx.response.status(404).json({ errors: [{ message: "product_not_found" }] });
        }
        await currentTrx()
            .table("product_favorites")
            .insert({ user_id: Number(ctx.auth.user!.id), product_id: productId, created_at: DateTime.utc().toSQL() })
            .onConflict(["user_id", "product_id"])
            .ignore();
        return { data: { id: productId, is_favorite: true } };
    }

    /**
     * `DELETE /api/v1/admin/products/:id/favorite` — unstar the product for the current admin.
     * Idempotent: deleting a non-existent favourite returns 204 just the same.
     */
    async unfavorite(ctx: HttpContext) {
        const productId = Number(ctx.params.id);
        await currentTrx()
            .from("product_favorites")
            .where({ user_id: Number(ctx.auth.user!.id), product_id: productId })
            .delete();
        return ctx.response.status(204);
    }

    /** Loads the subset of `productIds` the given admin has favourited — drives `is_favorite`. */
    private async loadFavoriteProductIds(userId: number | undefined, productIds: number[]): Promise<Set<number>> {
        if (userId === undefined || productIds.length === 0) return new Set();
        const rows = await currentTrx()
            .from("product_favorites")
            .where("user_id", userId)
            .whereIn("product_id", productIds)
            .select("product_id");
        return new Set(rows.map((r) => Number(r.product_id)));
    }

    /**
     * Resolves the cross-controller transformer options — currently just the global low-stock
     * threshold setting. Reads through {@link SettingsService} so the value is cached and a
     * single SQL hit serves every concurrent request until the operator updates the setting.
     */
    private async transformerOptions(): Promise<ProductTransformerOptions> {
        return { defaultLowStockThreshold: await defaultLowStockThreshold() };
    }

    private async reload(id: bigint | number | string): Promise<Product | null> {
        const product = await Product.query()
            .where("id", String(id))
            .preload("translations")
            .preload("images", (q) => q.preload("media"))
            .preload("variations", (q) => q.preload("translations").preload("attributePins"))
            .preload("attributeLinks", (q) => q.preload("terms"))
            .preload("customAttributes", (q) => q.orderBy("position"))
            .preload("categories", (q) => q.preload("translations"))
            .preload("tags", (q) => q.preload("translations"))
            .preload("brands", (q) => q.preload("translations"))
            .preload("inventoryItems")
            .preload("downloads", (q) => q.preload("media").orderBy("position"))
            .preload("upsells", (q) => q.pivotColumns(["position"]))
            .preload("crossSells", (q) => q.pivotColumns(["position"]))
            .preload("groupedMembers", (q) => q.pivotColumns(["position"]))
            .first();
        await loadSampleFlags("product", [product]);
        return product;
    }
}

/**
 * Truthy check for boolean-shaped query params. Accepts `1`, `"1"`, `"true"`, `true`, etc.
 * The SDK serializes booleans as the string `"true"`, but curl + form-encoded clients tend to
 * send `"1"` — coerce both forms to a real boolean.
 */
function truthy(value: unknown): boolean {
    if (value === true) return true;
    if (value === false || value === null || value === undefined) return false;
    const s = String(value).toLowerCase();
    return s === "1" || s === "true" || s === "yes" || s === "on";
}

/**
 * Split a multi-select facet query value into trimmed, non-empty strings. Accepts both the
 * comma-joined form (`?stock_status=instock,onbackorder`) and the repeated-key array form
 * (`?stock_status=instock&stock_status=onbackorder`) Adonis hands back as an array.
 */
function csvStrings(value: unknown): string[] {
    if (value === undefined || value === null) return [];
    const arr = Array.isArray(value) ? value : String(value).split(",");
    return arr.map((v) => String(v).trim()).filter((v) => v.length > 0);
}

/** {@link csvStrings} narrowed to positive finite integers — pivot id facets (category/brand/tag). */
function csvNumbers(value: unknown): number[] {
    return csvStrings(value)
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n) && n > 0);
}

function assignProductFields(row: Product, payload: Record<string, unknown>): void {
    if (payload.type !== undefined) row.type = payload.type as string;
    if (payload.sku !== undefined) row.sku = (payload.sku as string | null) ?? null;
    if (payload.gtin !== undefined) (row as unknown as { gtin: string | null }).gtin = (payload.gtin as string | null) ?? null;
    if (payload.status !== undefined) row.status = payload.status as string;
    if (payload.catalog_visibility !== undefined) row.catalogVisibility = payload.catalog_visibility as string;
    if (payload.featured !== undefined) row.featured = !!payload.featured;
    if (payload.virtual !== undefined) row.virtual = !!payload.virtual;
    if (payload.downloadable !== undefined) row.downloadable = !!payload.downloadable;
    if (payload.regular_price !== undefined) row.regularPrice = (payload.regular_price as number | null) ?? null;
    if (payload.sale_price !== undefined) row.salePrice = (payload.sale_price as number | null) ?? null;
    if (payload.sale_starts_at !== undefined)
        row.saleStartsAt = payload.sale_starts_at ? DateTime.fromJSDate(payload.sale_starts_at as Date) : null;
    if (payload.sale_ends_at !== undefined)
        row.saleEndsAt = payload.sale_ends_at ? DateTime.fromJSDate(payload.sale_ends_at as Date) : null;
    if (payload.tax_class_id !== undefined) row.taxClassId = (payload.tax_class_id as number | null) ?? null;
    if (payload.tax_status !== undefined) row.taxStatus = payload.tax_status as string;
    if (payload.shipping_class_id !== undefined) row.shippingClassId = (payload.shipping_class_id as number | null) ?? null;
    if (payload.weight_grams !== undefined) row.weightGrams = (payload.weight_grams as number | null) ?? null;
    if (payload.length_mm !== undefined) row.lengthMm = (payload.length_mm as number | null) ?? null;
    if (payload.width_mm !== undefined) row.widthMm = (payload.width_mm as number | null) ?? null;
    if (payload.height_mm !== undefined) row.heightMm = (payload.height_mm as number | null) ?? null;
    if (payload.sold_individually !== undefined) row.soldIndividually = !!payload.sold_individually;
    if (payload.reviews_allowed !== undefined) row.reviewsAllowed = !!payload.reviews_allowed;
    if (payload.external_url !== undefined) row.externalUrl = (payload.external_url as string | null) ?? null;
    if (payload.menu_order !== undefined) row.menuOrder = payload.menu_order as number;
    if (payload.attributes !== undefined) row.attributes = payload.attributes ?? {};
    if (payload.pos_available !== undefined) {
        (row as unknown as { posAvailable: boolean }).posAvailable = !!payload.pos_available;
    }
    if (payload.default_variation_id !== undefined) {
        (row as unknown as { defaultVariationId: number | null }).defaultVariationId =
            (payload.default_variation_id as number | null) ?? null;
    }
}

/**
 * What a grant request may not do in `POST /admin/products/batch` (`docs/mcp.md` §4.9.5): create
 * products, hard-delete them, or send more than {@link GRANT_PRODUCT_BATCH_MAX} items. Checked on
 * the raw body before validation.
 */
function assertGrantBatch(ctx: HttpContext): void {
    if (!grantOf(ctx)) return;
    const body = ctx.request.body() as Record<string, unknown>;
    if (Array.isArray(body.create) && body.create.length > 0) refuseForGrant(ctx, "create");
    if (Object.hasOwn(body, "forceDeletedIds")) refuseForGrant(ctx, "forceDeletedIds");
    const deletes = Array.isArray(body.delete) ? (body.delete as unknown[]) : [];
    if (deletes.some((entry) => entry !== null && typeof entry === "object" && (entry as { force?: unknown }).force === true)) {
        refuseForGrant(ctx, "force");
    }
    const items = deletes.length + (Array.isArray(body.update) ? body.update.length : 0);
    if (items > GRANT_PRODUCT_BATCH_MAX) refuseForGrant(ctx, "items", "too_many");
}
