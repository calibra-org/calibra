import "server-only";
import type { StorefrontSchemas } from "@calibra/sdk";
import type { Locale } from "@calibra/shared/i18n";
import { cacheLife, cacheTag } from "next/cache";

import { isNotFound } from "#/lib/errors";

import { publicApi, type TenantKey } from "./client";
import { LOCAL_ONLY_TAG, tagsFor, tenantTag } from "./tags";

type Schemas = StorefrontSchemas["schemas"];
export type StorefrontPage = Schemas["StorefrontPage"];
export type StorefrontPageSitemap = Schemas["StorefrontPageSitemap"];

/**
 * A LIVE content page's published body and meta (`GET /storefront/pages/{id}`), or `null`. The proxy
 * only rewrites ids that are in the shop's live index, so a `null` here is a race with a hide or a
 * trash: it is kept a minute in this replica only ({@link LOCAL_ONLY_TAG}), never in the shared cache.
 *
 * Tagged with the page's own tag and `pagerefs` (the refs embedded in every page body), never
 * `pages`: publishing page A never busts page B (docs/pages.md §6.5).
 */
export async function publishedPage(tenant: TenantKey, locale: Locale, id: number): Promise<StorefrontPage | null> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "page", id), tenantTag(tenant.slug, "pagerefs")));
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/pages/{id}", {
            params: { path: { id } },
        });
        if (data?.data) return data.data;
    } catch (error) {
        if (!isNotFound(error)) throw error;
    }
    cacheTag(LOCAL_ONLY_TAG);
    return null;
}

/** The shop's live, indexable pages for `/sitemap.xml` (`GET /storefront/pages/sitemap`). */
export async function pageSitemap(tenant: TenantKey, locale: Locale): Promise<StorefrontPageSitemap> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "sitemap")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/pages/sitemap");
    if (!data?.data) throw new Error(`pageSitemap(): no sitemap for "${tenant.slug}"`);
    return data.data;
}

/**
 * The shop's primary origin (`https://shop.example`), for absolute canonical URLs. It rides on the
 * sitemap payload, but is cached on its own with the shop's `tenant` tag only (a domain change busts
 * every tag of the shop): a page shell that reads it must not carry `sitemap`, or publishing one page
 * would bust every other page's shell. Throws when it cannot be read (an error is never cached).
 */
export async function shopOrigin(tenant: TenantKey, locale: Locale): Promise<string> {
    "use cache: remote";
    cacheLife("reference");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "tenant")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/pages/sitemap");
    if (!data?.data) throw new Error(`shopOrigin(): no sitemap for "${tenant.slug}"`);
    return data.data.base_url;
}
