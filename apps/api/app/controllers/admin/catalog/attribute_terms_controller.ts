import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import ProductAttribute from "#models/product_attribute";
import ProductAttributeTerm from "#models/product_attribute_term";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { upsertTranslations, withTransaction } from "#services/catalog_writer";
import { reorderSiblings, withReorderErrors } from "#services/reorder_service";
import { currentTenantId } from "#services/tenant_context";
import { adminAttributeTermsView } from "#table_views/admin/attribute_terms";
import { collection, resource } from "#transformers/api_envelope";
import ProductAttributeTermTransformer from "#transformers/product_attribute_term_transformer";
import { adminReorderValidator } from "#validators/admin/reorder_validator";
import { createAttributeTermValidator, updateAttributeTermValidator } from "#validators/catalog/attribute_validator";

const TERM_FIELDS = ["name", "slug", "description"] as const;

/**
 * `maxLimit` is raised to 500 (above the TableView default cap of 100) so the terms view
 * (`useAttributeTermsList` requests `limit=200`) can fetch the whole set in one shot. Uniform
 * across the taxonomy family.
 */
const adminAttributeTermsListValidator = adminAttributeTermsView.compileStrict({
    extras: { q: vine.string().trim().maxLength(120).optional() },
    defaultLimit: 100,
    maxLimit: 500,
});

export default class AdminAttributeTermsController {
    async index(ctx: HttpContext) {
        const attribute = await ProductAttribute.find(ctx.params.attribute_id);
        if (!attribute) return ctx.response.status(404).json({ error: "attribute_not_found" });
        const parsed = await adminAttributeTermsListValidator.validate(ctx.request.qs());
        /** Parent-id scope is the authorisation surface; pre-applied so a forged
         * `?filter[]=attribute_id:eq:N` cannot cross-walk between attributes. */
        const builder = ProductAttributeTerm.query().where("attribute_id", String(attribute.id)).preload("translations");

        if (parsed.q !== undefined && parsed.q.length > 0) {
            const needle = `%${parsed.q.toLowerCase()}%`;
            builder.whereIn("product_attribute_terms.id", (nested) => {
                nested.select("term_id").from("product_attribute_term_translations").whereRaw("LOWER(name) LIKE ?", [needle]);
            });
        }

        const { data: rows, meta } = await adminAttributeTermsView.run<ProductAttributeTerm>(builder, parsed);
        const { data } = await collection<unknown>(
            ProductAttributeTermTransformer.transform(rows, ctx.i18n.locale).useVariant("forAdmin"),
        );
        return { data, meta };
    }

    async store(ctx: HttpContext) {
        const attribute = await ProductAttribute.find(ctx.params.attribute_id);
        if (!attribute) return ctx.response.status(404).json({ error: "attribute_not_found" });
        const payload = await ctx.request.validateUsing(createAttributeTermValidator);
        const row = await withTransaction(async (trx) => {
            const created = new ProductAttributeTerm();
            created.useTransaction(trx);
            created.attributeId = attribute.id;
            if (payload.menu_order !== undefined) created.menuOrder = payload.menu_order;
            await created.save();
            await upsertTranslations(
                trx,
                "product_attribute_term_translations",
                "term_id",
                created.id,
                payload.translations as never,
                TERM_FIELDS as never,
            );
            return created;
        });
        await row.load("translations");
        await CacheInvalidation.taxonomyChanged(currentTenantId());
        await recordAudit({
            ctx,
            action: "attribute_terms.create",
            entityKind: "attribute_term",
            entityId: Number(row.id),
            payload: { fields: Object.keys(payload) },
        });
        ctx.response.status(201);
        return resource(ProductAttributeTermTransformer.transform(row, ctx.i18n.locale).useVariant("forAdmin"));
    }

    /**
     * `POST /attributes/:attribute_id/terms/reorder` — the manual (`order_by = menu_order`) order of
     * an attribute's terms, set by dragging rows. `ids` must be every term of the attribute. An
     * unchanged order writes nothing and records no audit row.
     */
    async reorder(ctx: HttpContext) {
        const attribute = await ProductAttribute.find(ctx.params.attribute_id);
        if (!attribute) return ctx.response.status(404).json({ error: "attribute_not_found" });
        const { ids } = await ctx.request.validateUsing(adminReorderValidator);
        const { changed, rows } = await withReorderErrors(ctx, () =>
            reorderSiblings({
                model: ProductAttributeTerm,
                attribute: "menuOrder",
                ids,
                scope: (query) => query.where("attribute_id", String(attribute.id)).preload("translations"),
            }),
        );
        if (changed) {
            await recordAudit({
                ctx,
                action: "attribute_terms.reorder",
                entityKind: "product_attribute",
                entityId: attribute.id,
                payload: { ids },
            });
            await CacheInvalidation.taxonomyChanged(currentTenantId());
        }
        const { data } = await collection<unknown>(
            ProductAttributeTermTransformer.transform(rows, ctx.i18n.locale).useVariant("forAdmin"),
        );
        return { data };
    }

    async update(ctx: HttpContext) {
        const row = await ProductAttributeTerm.query()
            .where("attribute_id", String(ctx.params.attribute_id))
            .where("id", ctx.params.id)
            .first();
        if (!row) return ctx.response.status(404).json({ error: "term_not_found" });
        const payload = await ctx.request.validateUsing(updateAttributeTermValidator);
        await withTransaction(async (trx) => {
            row.useTransaction(trx);
            if (payload.menu_order !== undefined) row.menuOrder = payload.menu_order;
            await row.save();
            if (payload.translations) {
                await upsertTranslations(
                    trx,
                    "product_attribute_term_translations",
                    "term_id",
                    row.id,
                    payload.translations as never,
                    TERM_FIELDS as never,
                );
            }
        });
        await row.load("translations");
        await CacheInvalidation.taxonomyChanged(currentTenantId());
        await recordAudit({
            ctx,
            action: "attribute_terms.update",
            entityKind: "attribute_term",
            entityId: Number(row.id),
            payload: { fields: Object.keys(payload) },
        });
        return resource(ProductAttributeTermTransformer.transform(row, ctx.i18n.locale).useVariant("forAdmin"));
    }

    async destroy(ctx: HttpContext) {
        const row = await ProductAttributeTerm.query()
            .where("attribute_id", String(ctx.params.attribute_id))
            .where("id", ctx.params.id)
            .first();
        if (!row) return ctx.response.status(404).json({ error: "term_not_found" });
        await row.delete();
        await recordAudit({ ctx, action: "attribute_terms.delete", entityKind: "attribute_term", entityId: Number(row.id) });
        await CacheInvalidation.taxonomyChanged(currentTenantId());
        return ctx.response.status(204);
    }
}
