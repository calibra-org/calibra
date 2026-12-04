import "server-only";
import type { StorefrontSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { cacheLife, cacheTag } from "next/cache";

import { isNotFound } from "#/lib/errors";

import { publicApi, type TenantKey } from "./client";
import { boundaryLife } from "./life";
import { LOCAL_ONLY_TAG, tagsFor, tenantTag } from "./tags";

type Schemas = StorefrontSchemas["schemas"];
export type ProductDetail = Schemas["ProductDetail"];
export type Review = Schemas["Review"];

/**
 * A product by its localized slug, or `null` when no product has that slug in this locale. Tagged
 * with the product (its writes, media, stock-status flips and review moderation bust it), the
 * shop's taxonomy and categories (the names it embeds) and deals (its live deal). A `null` is
 * kept a minute in this replica only ({@link LOCAL_ONLY_TAG}; the profile stays long-lived so the miss is decided in the page shell, answering a real 404), tagged with the catalog so the
 * product that later takes the slug busts it: unknown slugs never reach the shared store.
 */
export async function productBySlug(tenant: TenantKey, locale: Locale, slug: string): Promise<ProductDetail | null> {
    "use cache: remote";
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/products/{slug}", {
            params: { path: { slug } },
        });
        const product = data?.data ?? null;
        if (!product) {
            cacheLife("catalog");
            cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "catalog"), LOCAL_ONLY_TAG));
            return null;
        }
        const capped = boundaryLife([product], Date.now());
        if (capped) cacheLife(capped);
        else cacheLife("catalog");
        cacheTag(
            ...tagsFor(
                tenant.slug,
                tenantTag(tenant.slug, "product", product.id),
                tenantTag(tenant.slug, "categories"),
                tenantTag(tenant.slug, "taxonomy"),
                tenantTag(tenant.slug, "deals"),
                /** The detail carries the product page's recommendation lists (W1–W3, the nightly run busts them). */
                tenantTag(tenant.slug, "recs", product.id),
                tenantTag(tenant.slug, "recs"),
            ),
        );
        return product;
    } catch (error) {
        if (!isNotFound(error)) throw error;
        cacheLife("catalog");
        cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "catalog"), LOCAL_ONLY_TAG));
        return null;
    }
}

/** Variation id → its `image_media_id` (the detail payload omits it). */
export async function variationImages(
    tenant: TenantKey,
    locale: Locale,
    productId: number,
): Promise<Record<number, number | null>> {
    "use cache: remote";
    cacheLife("catalog");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "product", productId)));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/products/{id}/variations", {
        params: { path: { id: productId } },
    });
    return Object.fromEntries((data?.data ?? []).map((row) => [row.id, row.image_media_id ?? null]));
}

/** Approved reviews of a product, newest first. */
export async function productReviews(tenant: TenantKey, locale: Locale, productId: number): Promise<Review[]> {
    "use cache: remote";
    cacheLife("catalog");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "reviews", productId)));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/products/{id}/reviews", {
        params: { path: { id: productId } },
    });
    return data?.data ?? [];
}
