import "server-only";
import { cacheLife, cacheTag } from "next/cache";

import { isTenantSlug, tagsFor, tenantTag } from "#/lib/data/public/tags";

import { TENANT_HEADER } from "./constants";

/** Thrown (never cached) when a ref names no active shop. */
class NoShop extends Error {}

/**
 * The shop slug behind a tenant ref (a subdomain slug or a custom domain), for route handlers under
 * `/api`, which sit outside the proxy and only know the Host. Cached briefly and tagged with the
 * shop it resolved to, so a domain moving or a shop being suspended busts it (`t:{slug}`). An unknown
 * ref throws instead of returning, so a stranger's random Host never fills the cache.
 */
async function slugForRef(ref: string): Promise<string> {
    "use cache: remote";
    const base = (process.env.API_BASE_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL)?.replace(/\/+$/, "");
    if (!base) throw new NoShop("no API base URL");
    const res = await fetch(`${base}/api/v1/storefront/tenant`, {
        headers: { [TENANT_HEADER]: ref, accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new NoShop(`tenant ref answered ${res.status}`);
    const slug = ((await res.json()) as { data?: { slug?: unknown } }).data?.slug;
    if (typeof slug !== "string" || !isTenantSlug(slug)) throw new NoShop("tenant payload has no slug");
    cacheLife({ stale: 60, revalidate: 60, expire: 300 });
    cacheTag(...tagsFor(slug, tenantTag(slug, "tenant")));
    return slug;
}

/** The slug for a ref, or `null` when the ref names no active shop (or the API is unreachable). */
export async function tenantSlugForRef(ref: string | null): Promise<string | null> {
    if (!ref) return null;
    try {
        return await slugForRef(ref);
    } catch {
        return null;
    }
}
