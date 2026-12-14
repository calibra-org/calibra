import "server-only";
import { headers } from "next/headers";

import { tenantKeyOf } from "#/lib/data/public/client";
import { pageSitemap, type StorefrontPageSitemap } from "#/lib/data/public/pages";
import { postFeed, postSitemap, type StorefrontPostFeed, type StorefrontPostSitemap } from "#/lib/data/public/posts";
import { isTenantSlug } from "#/lib/data/public/tags";
import { currentTenant } from "#/lib/tenant/current-tenant";

/**
 * The sitemap of the shop a `/sitemap.xml` or `/robots.txt` request is for. The proxy rewrote the
 * request to `/internal/seo/{slug}/…` with the shop it validated; the handler trusts that shop only
 * next to the proxy's mark ({@link currentTenant}) and only when it is the route's own `[tenant]`, so
 * a request that reached `/internal/*` some other way names no shop. `undefined`: no shop; `null`:
 * the API could not be read.
 */
export async function seoSitemap(param: string): Promise<StorefrontPageSitemap | null | undefined> {
    if (!(await isSeoTenant(param))) return undefined;
    const locale = (await headers()).get("accept-language")?.startsWith("en") ? "en" : "fa";
    try {
        return await pageSitemap(tenantKeyOf(param), locale);
    } catch {
        return null;
    }
}

/** Whether `param` is the shop the proxy validated for this request (see {@link seoSitemap}). */
async function isSeoTenant(param: string): Promise<boolean> {
    const tenant = await currentTenant();
    return Boolean(tenant && tenant.slug === param && isTenantSlug(param));
}

/** The blog's sitemap rows of the shop (same trust rule); `null` when the API could not be read. */
export async function seoBlogSitemap(param: string): Promise<StorefrontPostSitemap | null | undefined> {
    if (!(await isSeoTenant(param))) return undefined;
    try {
        return await postSitemap(tenantKeyOf(param));
    } catch {
        return null;
    }
}

/** The blog's RSS feed data of the shop (same trust rule); `null` when the API could not be read. */
export async function seoFeed(param: string): Promise<StorefrontPostFeed | null | undefined> {
    if (!(await isSeoTenant(param))) return undefined;
    try {
        return await postFeed(tenantKeyOf(param));
    } catch {
        return null;
    }
}
