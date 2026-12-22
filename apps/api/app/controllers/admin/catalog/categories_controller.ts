import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import ProductCategory from "#models/product_category";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { upsertTranslations, withTransaction } from "#services/catalog_writer";
import { reorderCategoryChildren, withReorderErrors } from "#services/reorder_service";
import { SampleDataService } from "#services/samples/sample_data_service";
import { loadSampleFlags } from "#services/samples/sample_flags";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminCategoriesView } from "#table_views/admin/categories";
import { collection, resource } from "#transformers/api_envelope";
import ProductCategoryTransformer from "#transformers/product_category_transformer";
import { adminCategoryReorderValidator } from "#validators/admin/reorder_validator";
import { createCategoryValidator, updateCategoryValidator } from "#validators/catalog/taxonomy_validator";

const TAXONOMY_FIELDS = ["name", "slug", "description"] as const;

/** Localized validation messages (`messages.validator.messages.<field>.<rule>`), e.g. an unknown `icon`. */
const validationMessages = (ctx: HttpContext) => ({
    messagesProvider: ctx.i18n.createMessagesProvider("messages.validator"),
});

/** The audit payload of a category write: the scalar columns it set, never the full translation rows. */
function auditFields(payload: Record<string, unknown>): Record<string, unknown> {
    const { translations, ...fields } = payload;
    const locales = Array.isArray(translations) ? translations.map((row: { locale?: unknown }) => row.locale) : undefined;
    return locales === undefined ? fields : { ...fields, locales };
}

/**
 * `maxLimit` is raised to 500 (above the TableView default cap of 100) so the category tree
 * picker (`useCategoriesTree` defaults to `limit=500`) and the categories list page
 * (`limit=200`) can fetch the whole set in one shot. Uniform across the taxonomy family.
 */
const adminCategoriesListValidator = adminCategoriesView.compileStrict({
    extras: { q: vine.string().trim().maxLength(120).optional() },
    defaultLimit: 100,
    maxLimit: 500,
});

export default class AdminCategoriesController {
    async index(ctx: HttpContext) {
        const parsed = await adminCategoriesListValidator.validate(ctx.request.qs());
        const builder = ProductCategory.query()
            .preload("translations")
            .preload("image")
            .withCount("products", (q) => q.as("used_count"));

        if (parsed.q !== undefined && parsed.q.length > 0) {
            const needle = `%${parsed.q.toLowerCase()}%`;
            /** `slug` lives on the translations table, not `product_categories`, so both the
             * name and slug needles match against `product_category_translations`. */
            builder.whereIn("product_categories.id", (nested) => {
                nested
                    .select("category_id")
                    .from("product_category_translations")
                    .whereRaw("LOWER(name) LIKE ?", [needle])
                    .orWhereRaw("LOWER(slug) LIKE ?", [needle]);
            });
        }

        const { data: rows, meta } = await adminCategoriesView.run<ProductCategory>(builder, parsed);
        await loadSampleFlags("category", rows);
        const { data } = await collection<unknown>(
            ProductCategoryTransformer.transform(rows, ctx.i18n.locale).useVariant("forAdmin"),
        );
        return { data, meta };
    }

    async show(ctx: HttpContext) {
        const row = await ProductCategory.query().where("id", ctx.params.id).preload("translations").preload("image").first();
        if (!row) return ctx.response.status(404).json({ error: "category_not_found" });
        await loadSampleFlags("category", [row]);
        return resource(ProductCategoryTransformer.transform(row, ctx.i18n.locale).useVariant("forAdmin"));
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createCategoryValidator, validationMessages(ctx));
        const row = await withTransaction(async (trx) => {
            const created = new ProductCategory();
            created.useTransaction(trx);
            created.parentId = (payload.parent_id ?? null) as bigint | number | null;
            if (payload.display !== undefined) created.display = payload.display;
            created.imageMediaId = (payload.image_media_id ?? null) as bigint | number | null;
            created.icon = payload.icon ?? null;
            if (payload.menu_order !== undefined) created.menuOrder = payload.menu_order;
            await created.save();
            await upsertTranslations(
                trx,
                "product_category_translations",
                "category_id",
                created.id,
                payload.translations as never,
                TAXONOMY_FIELDS as never,
            );
            return created;
        });
        await row.load("translations");
        await row.load("image");
        await recordAudit({
            ctx,
            action: "categories.create",
            entityKind: "product_category",
            entityId: row.id,
            payload: auditFields(payload),
        });
        await CacheInvalidation.taxonomyChanged(currentTenantId());
        ctx.response.status(201);
        return resource(ProductCategoryTransformer.transform(row, ctx.i18n.locale).useVariant("forAdmin"));
    }

    async update(ctx: HttpContext) {
        const row = await ProductCategory.query().where("id", ctx.params.id).first();
        if (!row) return ctx.response.status(404).json({ error: "category_not_found" });
        const payload = await ctx.request.validateUsing(updateCategoryValidator, validationMessages(ctx));
        await withTransaction(async (trx) => {
            row.useTransaction(trx);
            if (payload.parent_id !== undefined) row.parentId = payload.parent_id as bigint | number | null;
            if (payload.display !== undefined) row.display = payload.display;
            if (payload.image_media_id !== undefined) row.imageMediaId = payload.image_media_id as bigint | number | null;
            if (payload.icon !== undefined) row.icon = payload.icon;
            if (payload.menu_order !== undefined) row.menuOrder = payload.menu_order;
            await row.save();
            if (payload.translations) {
                await upsertTranslations(
                    trx,
                    "product_category_translations",
                    "category_id",
                    row.id,
                    payload.translations as never,
                    TAXONOMY_FIELDS as never,
                );
            }
            await SampleDataService.adoptEdited("category", [row.id]);
        });
        await row.load("translations");
        await row.load("image");
        await loadSampleFlags("category", [row]);
        await recordAudit({
            ctx,
            action: "categories.update",
            entityKind: "product_category",
            entityId: row.id,
            payload: auditFields(payload),
        });
        await CacheInvalidation.taxonomyChanged(currentTenantId());
        return resource(ProductCategoryTransformer.transform(row, ctx.i18n.locale).useVariant("forAdmin"));
    }

    /**
     * `POST /categories/reorder` — one drop in the category tree: the full child list of `parent_id`
     * in its new order, including a node dragged in from another parent. One transactional write
     * replaces the per-row PATCH fan-out; an unchanged tree writes nothing and records no audit row.
     */
    async reorder(ctx: HttpContext) {
        const { parent_id: parentId, ids } = await ctx.request.validateUsing(adminCategoryReorderValidator);
        const { changed } = await withReorderErrors(ctx, () => reorderCategoryChildren(parentId, ids));
        if (changed) {
            await recordAudit({
                ctx,
                action: "categories.reorder",
                entityKind: "product_category",
                entityId: parentId,
                payload: { ids },
            });
            await CacheInvalidation.taxonomyChanged(currentTenantId());
        }
        const rows = await ProductCategory.query()
            .whereIn("id", ids)
            .preload("translations")
            .preload("image")
            .withCount("products", (q) => q.as("used_count"));
        await SampleDataService.adoptEdited("category", ids);
        await loadSampleFlags("category", rows);
        const position = new Map(ids.map((id, index) => [id, index]));
        rows.sort((a, b) => (position.get(Number(a.id)) ?? 0) - (position.get(Number(b.id)) ?? 0));
        const { data } = await collection<unknown>(
            ProductCategoryTransformer.transform(rows, ctx.i18n.locale).useVariant("forAdmin"),
        );
        return { data };
    }

    async destroy(ctx: HttpContext) {
        const row = await ProductCategory.find(ctx.params.id);
        if (!row) return ctx.response.status(404).json({ error: "category_not_found" });
        const linked = (await currentTrx()
            .from("product_category_links")
            .where("category_id", String(row.id))
            .select("product_id")) as Array<{ product_id: string | number }>;
        await SampleDataService.keepingUntouched(
            linked.map((link) => Number(link.product_id)),
            () => row.delete(),
        );
        await recordAudit({ ctx, action: "categories.delete", entityKind: "product_category", entityId: Number(row.id) });
        await CacheInvalidation.taxonomyChanged(currentTenantId());
        return ctx.response.status(204);
    }
}
