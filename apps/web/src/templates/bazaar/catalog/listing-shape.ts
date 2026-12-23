import "server-only";
import type { Locale } from "@raayti/shared/i18n";
import { cacheLife, cacheTag } from "next/cache";
import { locale as rootLocale, tenant as rootTenant } from "next/root-params";
import { cache } from "react";

import { toCardProduct } from "#/lib/client/card-product";
import { type ProductListQuery, productListLive } from "#/lib/data/public/catalog";
import { publicApi, type TenantKey, tenantKeyOf } from "#/lib/data/public/client";
import { canonicalKey } from "#/lib/data/public/keys";
import { tagsFor } from "#/lib/data/public/tags";

import { type CardRows, cardRows } from "./card-rows";

/**
 * What a listing or a category landing looked like the last time anyone read it: how many products,
 * the price span, which rows its cards carry. Only skeletons read it, to hold the exact space of the
 * page that is about to arrive, so it is kept on purpose for longer than the products themselves and
 * no product write busts it: a skeleton must never wait for the read it stands in for. A stale shape
 * costs a few pixels, never a wrong price (the page renders from its own data).
 */
export interface ListingShape {
    total: number;
    /** Minor units, as the API sends it. */
    price: { min: number; max: number } | null;
    cards: CardRows[];
}

export interface LandingShape {
    total: number;
    price: { min: number; max: number } | null;
    rankedBy: "sales" | "engagement";
    /** How many products each block shows (`0`: the block is not drawn). */
    ranked: number;
    deals: CardRows[];
    newest: CardRows[];
    featured: CardRows[];
}

/** Fresh for an hour, refreshed in the background, and still usable after a quiet week. */
const SHAPE_LIFE = { stale: 300, revalidate: 3600, expire: 604_800 };

async function facetsOf(tenant: TenantKey, locale: Locale, query: ProductListQuery) {
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/products/facets", { params: { query } });
    return data?.data ?? null;
}

async function listingShapeOf(tenant: TenantKey, locale: Locale, key: string): Promise<ListingShape> {
    "use cache: remote";
    cacheLife(SHAPE_LIFE);
    cacheTag(...tagsFor(tenant.slug));
    const query = JSON.parse(key) as ProductListQuery;
    const { page: _page, limit: _limit, sort: _sort, ...filters } = query;
    const [list, facets] = await Promise.all([
        productListLive(tenant, locale, query),
        facetsOf(tenant, locale, filters as ProductListQuery),
    ]);
    return {
        total: list.meta.total,
        price: facets?.price ?? null,
        cards: list.data.map((product) => cardRows(toCardProduct(product))),
    };
}

async function landingShapeOf(tenant: TenantKey, locale: Locale, categoryId: number): Promise<LandingShape> {
    "use cache: remote";
    cacheLife(SHAPE_LIFE);
    cacheTag(...tagsFor(tenant.slug));
    const category = String(categoryId);
    const list = (query: ProductListQuery) => productListLive(tenant, locale, { category, ...query });
    const [deals, popular, newest, featured, facets] = await Promise.all([
        list({ on_sale: true, limit: 16 }),
        list({ sort: "popularity", limit: 12 }),
        list({ sort: "newest", limit: 12 }),
        list({ featured: true, limit: 12 }),
        facetsOf(tenant, locale, { category }),
    ]);
    const rows = (page: typeof deals) => page.data.map((product) => cardRows(toCardProduct(product)));
    return {
        total: popular.meta.total,
        price: facets?.price ?? null,
        rankedBy: popular.meta.ranked_by === "sales" ? "sales" : "engagement",
        ranked: popular.data.length,
        deals: rows({ ...deals, data: deals.data.filter((product) => product.on_sale) }),
        newest: rows(newest),
        featured: rows(featured),
    };
}

async function scope(): Promise<{ tenant: TenantKey; locale: Locale }> {
    const [slug, locale] = await Promise.all([rootTenant(), rootLocale()]);
    return { tenant: tenantKeyOf(slug as string), locale: locale as Locale };
}

/**
 * The shape of a listing for a query the SHOP decides (its own category, collection or default sort),
 * never one read from the URL: those are endless. `null` when it cannot be read.
 */
export async function listingShape(query: ProductListQuery): Promise<ListingShape | null> {
    try {
        const { tenant, locale } = await scope();
        return await listingShapeOf(tenant, locale, canonicalKey(query as Parameters<typeof canonicalKey>[0]));
    } catch {
        return null;
    }
}

/** The shape of a category's landing blocks, or `null` when it cannot be read. */
export const landingShape = cache(async (categoryId: number): Promise<LandingShape | null> => {
    try {
        const { tenant, locale } = await scope();
        return await landingShapeOf(tenant, locale, categoryId);
    } catch {
        return null;
    }
});
