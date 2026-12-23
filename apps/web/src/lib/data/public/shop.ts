import "server-only";
import type { StorefrontSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { cacheLife, cacheTag } from "next/cache";

import { isNotFound } from "#/lib/errors";
import type { CurrencyDisplay } from "#/lib/format";

import { publicApi, type TenantKey } from "./client";
import { boundaryLife } from "./life";
import { LOCAL_ONLY_TAG, tagsFor, tenantTag } from "./tags";

type Schemas = StorefrontSchemas["schemas"];
export type StorefrontDeals = Schemas["StorefrontDeals"];
export type StorefrontCollection = Schemas["StorefrontCollection"];
export type HomeCollections = Schemas["HomeCollections"];
export type PublishedDesign = Schemas["PublishedDesign"];
export type Region = Schemas["Region"];

export type StorefrontTenant = Schemas["StorefrontTenant"];

/**
 * The shop's public profile and branding (`GET /storefront/tenant`). The proxy already validated the
 * shop for this request; this is the cached copy the shell renders from (name, logo, palette, fonts),
 * busted by `t:{slug}:tenant` (branding, theme publish) and `t:{slug}` (status, template, domain).
 * Anything but a profile throws, so nothing is cached for it: a slug that names no shop (a 404) or a
 * suspended shop (503) never becomes a shared entry.
 */
export async function shopProfile(tenant: TenantKey, locale: Locale): Promise<StorefrontTenant> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "tenant")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/tenant");
    if (!data?.data) throw new Error(`shopProfile(): no shop "${tenant.slug}"`);
    return data.data;
}

/** The shop's display-currency settings (`GET /currency`), or `null` when the API has none. */
export async function currencyDisplay(tenant: TenantKey, locale: Locale): Promise<CurrencyDisplay | null> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "tenant")));
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/currency");
        return data?.data.display ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
}

/**
 * The shop's PUBLISHED Composer design for a template, or `null` when nothing was published. Never
 * the draft: drafts and version previews are read through the editor client (`apiEditor`) only, and
 * in the editor's browser Draft Mode makes this function re-run and store nothing.
 */
export async function publishedDesign(tenant: TenantKey, locale: Locale, template: string): Promise<PublishedDesign | null> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "design")));
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/design", {
            params: { query: { template } },
        });
        return data?.data ?? null;
    } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
    }
}

/** The deals block (curated, else automatic, else `source: "none"`), optionally for one category. */
export async function deals(tenant: TenantKey, locale: Locale, category: number | null, limit: number): Promise<StorefrontDeals> {
    "use cache: remote";
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "deals"), tenantTag(tenant.slug, "catalog")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/deals", {
        params: { query: { limit, ...(category ? { category } : {}) } },
    });
    const block = data?.data ?? { source: "none", ends_at: null, total: 0, fallback_enabled: true, categories: [], products: [] };
    const capped = boundaryLife([...block.products, { sale_ends_at: block.ends_at }], Date.now());
    if (capped) cacheLife(capped);
    else cacheLife("catalog");
    return block;
}

/**
 * A public collection's header by slug, or `null` when it is missing or private (a `null` is kept a
 * minute in this replica only, see `LOCAL_ONLY_TAG`).
 */
export async function collectionBySlug(tenant: TenantKey, locale: Locale, slug: string): Promise<StorefrontCollection | null> {
    "use cache: remote";
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "collections")));
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/collections/{slug}", {
            params: { path: { slug } },
        });
        if (data?.data) {
            cacheLife("shop");
            return data.data;
        }
    } catch (error) {
        if (!isNotFound(error)) throw error;
    }
    cacheLife("shop");
    cacheTag(LOCAL_ONLY_TAG);
    return null;
}

/** The collections shown as home rails (with their products). */
export async function homeCollections(tenant: TenantKey, locale: Locale, limit: number): Promise<HomeCollections> {
    "use cache: remote";
    cacheLife("catalog");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "collections"), tenantTag(tenant.slug, "catalog")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/home-collections", {
        params: { query: { limit } },
    });
    return data?.data ?? { fallback_enabled: true, rails: [] };
}

/** The provinces a shopper can deliver to (platform reference data). */
export async function regions(tenant: TenantKey, locale: Locale): Promise<Region[]> {
    "use cache: remote";
    cacheLife("reference");
    cacheTag(...tagsFor(tenant.slug));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/regions", {
        params: { query: { country: "IR" } },
    });
    return data?.data ?? [];
}

/** Where a shop can deliver: every province with its cities, the capital first (see `GET /api/regions/places`). */
export interface ProvincePlaces {
    id: number;
    code: string;
    name: string;
    cities: { id: number; name: string }[];
}

/** Every province with all its cities (platform reference data), for finding a city by name. */
export async function places(tenant: TenantKey, locale: Locale): Promise<ProvincePlaces[]> {
    "use cache: remote";
    cacheLife("reference");
    cacheTag(...tagsFor(tenant.slug));
    const [provinces, { data }] = await Promise.all([
        regions(tenant, locale),
        publicApi(tenant, locale).storefront.GET("/api/v1/storefront/regions/cities", {}),
    ]);
    const byProvince = Map.groupBy(data?.data ?? [], (city) => city.region_id);
    return provinces.map(({ id, code, name }) => ({
        id,
        code,
        name: name ?? "",
        cities: (byProvince.get(id) ?? []).map((city) => ({ id: city.id, name: city.name })),
    }));
}

/** A province's cities (platform reference data). */
export async function cities(tenant: TenantKey, locale: Locale, regionId: number): Promise<Region[]> {
    "use cache: remote";
    cacheLife("reference");
    cacheTag(...tagsFor(tenant.slug));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/regions/{id}/cities", {
        params: { path: { id: regionId } },
    });
    return data?.data ?? [];
}
