import cache from "@adonisjs/cache/services/main";
import type { HttpContext } from "@adonisjs/core/http";

import ProductAttribute from "#models/product_attribute";
import ProductAttributeTerm from "#models/product_attribute_term";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { currentTenantId } from "#services/tenant_context";
import { collection } from "#transformers/api_envelope";
import ProductAttributeTermTransformer from "#transformers/product_attribute_term_transformer";
import ProductAttributeTransformer from "#transformers/product_attribute_transformer";

export default class AttributesController {
    /**
     * `GET /api/v1/attributes` — list attributes (color, size, etc.) with localized names. With
     * `include=terms` each attribute carries its terms (in `menu_order`), so a catalog facet bar or a
     * product page needs one call instead of one per attribute.
     */
    async index(ctx: HttpContext) {
        const locale = ctx.i18n.locale;
        const tenantId = currentTenantId();
        const withTerms = String(ctx.request.input("include", "")).split(",").includes("terms");

        if (withTerms) {
            return cache.getOrSet({
                key: CacheKeys.catalog.attributesWithTerms(tenantId, locale),
                ttl: "30m",
                tags: [CacheTags.catalogTaxonomy(tenantId)],
                factory: async () => {
                    const rows = await ProductAttribute.query()
                        .preload("translations")
                        .preload("terms", (q) => q.preload("translations").orderBy("menu_order", "asc").orderBy("id", "asc"))
                        .orderBy("id", "asc");
                    const attributes = (await collection(ProductAttributeTransformer.transform(rows, locale))).data as Array<
                        Record<string, unknown>
                    >;
                    const data = await Promise.all(
                        rows.map(async (row, index) => ({
                            ...attributes[index],
                            terms: (await collection(ProductAttributeTermTransformer.transform(row.terms ?? [], locale))).data,
                        })),
                    );
                    return { data };
                },
            });
        }

        return cache.getOrSet({
            key: CacheKeys.catalog.attributes(tenantId, locale),
            ttl: "30m",
            tags: [CacheTags.catalogTaxonomy(tenantId)],
            factory: async () => {
                const rows = await ProductAttribute.query().preload("translations").orderBy("id", "asc");
                return collection(ProductAttributeTransformer.transform(rows, locale));
            },
        });
    }

    /** `GET /api/v1/attributes/:id/terms` — terms for an attribute (404 for an unknown attribute). */
    async terms(ctx: HttpContext) {
        const locale = ctx.i18n.locale;
        const attributeId = Number(ctx.params.id);
        if (!Number.isInteger(attributeId) || attributeId <= 0) {
            return ctx.response.status(404).json({ error: "attribute_not_found" });
        }

        const cached = await cache.getOrSet({
            key: CacheKeys.catalog.attributeTerms(currentTenantId(), attributeId, locale),
            ttl: "30m",
            tags: [CacheTags.catalogTaxonomy(currentTenantId())],
            factory: async () => {
                const attribute = await ProductAttribute.find(attributeId);
                if (!attribute) return null;
                const terms = await ProductAttributeTerm.query()
                    .where("attribute_id", String(attribute.id))
                    .preload("translations")
                    .orderBy("menu_order", "asc")
                    .orderBy("id", "asc");
                return collection(ProductAttributeTermTransformer.transform(terms, locale));
            },
        });

        if (cached === null) {
            return ctx.response.status(404).json({ error: "attribute_not_found" });
        }
        return cached;
    }
}
