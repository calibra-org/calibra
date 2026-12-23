import "server-only";
import { getLocale, getTranslations } from "next-intl/server";

import { getAttributesWithTerms, getCategories, type ProductDetail } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import type { CategoryCrumb, SpecGroup, VariantAxis } from "#/lib/page-models/product";
import { deepestCategory, groupSpecRows, type SpecRow } from "#/lib/product-detail";
import { routes } from "#/lib/routes";
import { htmlToText, sanitizeHtml } from "#/lib/sanitize-html";
import { variationAxes } from "#/lib/variations";

/** What the product page's loading state draws from: the payload and shop-wide cached lists, nothing it has to wait for. */
export interface ProductSkeletonModel {
    product: ProductDetail;
    trail: CategoryCrumb[];
    axes: VariantAxis[];
    descriptionHtml: string;
    summary: string;
    specCount: number;
    specGroups: SpecGroup[];
}

/**
 * The parts of `loadProductPage` that need no request of their own, in the same words (the reviews,
 * the rails and the variation images are what the page waits for).
 */
export async function loadProductSkeleton(product: ProductDetail): Promise<ProductSkeletonModel> {
    const [t, locale, categories, attributes] = await Promise.all([
        getTranslations("product"),
        getLocale(),
        getCategories(),
        getAttributesWithTerms(),
    ]);
    const links = product.attribute_links ?? [];
    const attribute = (id: number) => attributes.find((entry) => entry.attribute.id === id);
    const term = (attributeId: number, termId: number) => attribute(attributeId)?.terms.find((entry) => entry.id === termId);

    const trail: CategoryCrumb[] = [];
    const byId = new Map(categories.map((category) => [category.id, category]));
    const linked = deepestCategory(product.categories ?? [], categories);
    let cursor = linked ? byId.get(linked.id) : undefined;
    while (cursor && !trail.some((crumb) => crumb.id === cursor!.id)) {
        const href = routes.category.generate({ slug: cursor.slug ?? String(cursor.id) });
        trail.unshift({ id: cursor.id, name: cursor.name ?? "", href });
        cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined;
    }

    const axes: VariantAxis[] = (product.type === "variable" ? variationAxes(links) : []).map((link) => {
        const displayType = links.find((entry) => entry.attribute_id === link.attribute_id)?.display_type ?? "button";
        return {
            ...link,
            name: attribute(link.attribute_id)?.attribute.name ?? "",
            displayType,
            terms: link.term_ids.map((id) => ({
                id,
                label: term(link.attribute_id, id)?.name ?? String(id),
                color: displayType === "color_swatch" ? (term(link.attribute_id, id)?.color_hex ?? null) : null,
            })),
        };
    });

    const size = [product.length_mm, product.width_mm, product.height_mm];
    const rows: SpecRow[] = [
        ...links
            .filter((link) => link.visible)
            .map((link) => ({
                label: attribute(link.attribute_id)?.attribute.name ?? "",
                value: link.term_ids.map((id) => term(link.attribute_id, id)?.name ?? "").join("، "),
            })),
        ...(product.custom_attributes ?? [])
            .filter((entry) => entry.visible)
            .map((entry) => ({ label: entry.name, value: entry.values.join("، "), group: entry.group_name ?? null })),
        { label: t("brand"), value: (product.brands ?? []).map((brand) => brand.name).join("، ") },
        { label: t("sku"), value: product.sku ?? "" },
        {
            label: t("weight"),
            value: product.weight_grams ? t("weightValue", { grams: formatNumber(product.weight_grams, locale) }) : "",
        },
        {
            label: t("dimensions"),
            value: size.every(Boolean)
                ? t("dimensionsValue", {
                      l: formatNumber(size[0]!, locale),
                      w: formatNumber(size[1]!, locale),
                      h: formatNumber(size[2]!, locale),
                  })
                : "",
        },
    ].filter((row) => row.label && row.value);

    return {
        product,
        trail,
        axes,
        descriptionHtml: sanitizeHtml(product.description),
        summary: htmlToText(product.short_description),
        specCount: rows.length,
        specGroups: groupSpecRows(rows, t("otherSpecs")),
    };
}
