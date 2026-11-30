/**
 * The storefront's cache-tag taxonomy (docs/performance.md §8.5). Every cached public entry carries
 * the tenant's root tag `t:{slug}` plus the kind tags of the data it holds, so the API can bust one
 * shop's catalog without touching another shop, and `t:{slug}` alone purges the whole shop. Pure:
 * the webhook receiver and the loaders share these builders, and tests pin the exact strings the API
 * sends.
 */

/** A shop slug: a DNS label, or the build-time placeholder (`__shell__`). */
const SLUG_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?|__shell__)$/;

/** Kind tags that carry no id. */
export type TagKind =
    | "tenant"
    | "design"
    | "catalog"
    | "categories"
    | "taxonomy"
    | "deals"
    | "collections"
    | "banners"
    | "shipping";

/** Kind tags scoped to one row (`t:{slug}:product:{id}`). */
export type ScopedTagKind = "product" | "reviews";

/** Whether a string is a valid shop slug (or the build placeholder). */
export function isTenantSlug(slug: string): boolean {
    return SLUG_RE.test(slug);
}

/** `t:{slug}` — attached to every entry of the shop: the "purge this shop" switch. */
export function tenantRootTag(slug: string): string {
    return `t:${slug}`;
}

/** `t:{slug}:{kind}`, or `t:{slug}:{kind}:{id}` for a row-scoped kind. */
export function tenantTag(slug: string, kind: TagKind): string;
export function tenantTag(slug: string, kind: ScopedTagKind, id: number | string): string;
export function tenantTag(slug: string, kind: TagKind | ScopedTagKind, id?: number | string): string {
    return id === undefined ? `t:${slug}:${kind}` : `t:${slug}:${kind}:${id}`;
}

/**
 * The full tag list of an entry: the shop's root tag first, then each kind tag. Duplicates are
 * dropped so a `cacheTag()` call never repeats itself.
 */
export function tagsFor(slug: string, ...tags: string[]): string[] {
    return [...new Set([tenantRootTag(slug), ...tags])];
}

/** `t:{slug}:{kind}` or `t:{slug}:{kind}:{id}`: kinds are lowercase words, ids are short and URL-safe. */
const KIND_TAG_RE = /^t:([a-z0-9-]+|__shell__):[a-z-]+(?::[A-Za-z0-9_-]{1,64})?$/;

/**
 * Whether `tag` belongs to the shop `slug`'s namespace: exactly `t:{slug}`, or a kind tag under it.
 * The revalidation webhook refuses any other tag, so even a leaked secret signed for one shop cannot
 * purge another shop's entries.
 */
export function isTenantTag(slug: string, tag: string): boolean {
    if (!isTenantSlug(slug) || tag.length > 256) return false;
    if (tag === tenantRootTag(slug)) return true;
    const match = KIND_TAG_RE.exec(tag);
    return match !== null && match[1] === slug;
}
