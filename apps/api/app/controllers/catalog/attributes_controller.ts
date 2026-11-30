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
     * `GET /api/v1/attributes` — list attributes (color, size, etc.) with localized names.
     * `include=terms` embeds each attribute's terms (`terms`, in the shop's order), so a catalog
     * filter or a product page reads every facet in one call instead of one per attribute.
     */
    async index(ctx: HttpContext) {
        const locale = ctx.i18n.locale;
        const include = String(ctx.request.input("include") ?? "")
            .split(",")
            .map((part) => part.trim());
        if (include.includes("terms")) return this.withTerms(locale);
        return cache.getOrSet({
            key: CacheKeys.catalog.attributes(currentTenantId(), locale),
            ttl: "30m",
            tags: [CacheTags.catalogTaxonomy(currentTenantId())],
            factory: async () => {
                const rows = await ProductAttribute.query().preload("translations").orderBy("id", "asc");
                return collection(ProductAttributeTransformer.transform(rows, locale));
            },
        });
    }

    /** Every attribute with its terms: two queries, grouped in memory, cached like the plain list. */
    private withTerms(locale: string) {
        return cache.getOrSet({
            key: CacheKeys.catalog.attributesWithTerms(currentTenantId(), locale),
            ttl: "30m",
            tags: [CacheTags.catalogTaxonomy(currentTenantId())],
            factory: async () => {
                const rows = await ProductAttribute.query().preload("translations").orderBy("id", "asc");
                const terms = await ProductAttributeTerm.query()
                    .preload("translations")
                    .orderBy("menu_order", "asc")
                    .orderBy("id", "asc");
                const [attributes, allTerms] = await Promise.all([
                    collection<Record<string, unknown> & { id: number }>(ProductAttributeTransformer.transform(rows, locale)),
                    collection<Record<string, unknown> & { attribute_id: number }>(
                        ProductAttributeTermTransformer.transform(terms, locale),
                    ),
                ]);
                return {
                    data: attributes.data.map((attribute) => ({
                        ...attribute,
                        terms: allTerms.data.filter((term) => term.attribute_id === attribute.id),
                    })),
                };
            },
        });
    }

    /** `GET /api/v1/attributes/:id/terms` — terms for an attribute. */
    async terms(ctx: HttpContext) {
        const locale = ctx.i18n.locale;
        const attributeId = Number(ctx.params.id);

        const attribute = await ProductAttribute.find(attributeId);
        if (!attribute) {
            return ctx.response.status(404).json({ error: "attribute_not_found" });
        }

        return cache.getOrSet({
            key: CacheKeys.catalog.attributeTerms(currentTenantId(), attribute.id, locale),
            ttl: "30m",
            tags: [CacheTags.catalogTaxonomy(currentTenantId())],
            factory: async () => {
                const terms = await ProductAttributeTerm.query()
                    .where("attribute_id", String(attribute.id))
                    .preload("translations")
                    .orderBy("menu_order", "asc")
                    .orderBy("id", "asc");
                return collection(ProductAttributeTermTransformer.transform(terms, locale));
            },
        });
    }
}
