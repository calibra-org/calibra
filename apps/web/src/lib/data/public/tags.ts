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
    | "shipping"
    /** The content page index (slugs, old slugs, liveness): busted on a slug or visibility change. */
    | "pages"
    /** The refs embedded in content page bodies (taxonomy, collections, media, linked pages, address). */
    | "pagerefs"
    /** The sitemap (live, indexable pages and their `lastmod`). */
    | "sitemap"
    /** The blog's post lists (index, archives, pinned) and every post's prev / next / related cards. */
    | "posts"
    /** The posts index (slugs, old slugs, archives and their page counts): busted on liveness and slug changes. */
    | "postindex"
    /** The refs embedded in post bodies (media, collections, link targets). */
    | "postrefs"
    /** The blog's categories and tags (tree, archive headers). */
    | "posttax"
    /** Every precomputed neighbour list of the shop (recommendations, `docs/recommendations-reference.md`). */
    | "recs";

/**
 * Kind tags scoped to one row (`t:{slug}:product:{id}`, `t:{slug}:page:{id}`: one content page,
 * `t:{slug}:post:{id}`: one blog post, `t:{slug}:recs:{id}`: one product's neighbour lists).
 */
export type ScopedTagKind = "product" | "reviews" | "page" | "post" | "recs";

/**
 * Added to an entry that must stay in the replica's own memory (a cached "no such slug"): the shared
 * cache handlers never write it to Redis and serve it for a minute (`apps/web/cache/quota.mjs`, same
 * string). Anyone can ask for endless unknown slugs, so those answers must not fill the shared store.
 */
export const LOCAL_ONLY_TAG = "raayti:local-only";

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

/** Every kind tag without an id, as the API sends it (`apps/api` `storefront_revalidate/tags.ts`). */
const TAG_KINDS: ReadonlySet<string> = new Set<TagKind>([
    "tenant",
    "design",
    "catalog",
    "categories",
    "taxonomy",
    "deals",
    "collections",
    "shipping",
    "pages",
    "pagerefs",
    "sitemap",
    "posts",
    "postindex",
    "postrefs",
    "posttax",
    "recs",
]);

/** Every row-scoped kind; their ids are database ids (positive integers). */
const SCOPED_TAG_KINDS: ReadonlySet<string> = new Set<ScopedTagKind>(["product", "reviews", "page", "post", "recs"]);

/**
 * Whether `tag` is a tag of the shop `slug`: exactly `t:{slug}`, a known kind `t:{slug}:{kind}`, or a
 * row-scoped kind with a numeric id `t:{slug}:{kind}:{id}`. The revalidation webhook refuses any other
 * tag, so a delivery can neither name another shop nor grow the tag ledger with made-up tags. (There
 * is one shared webhook secret, so this protects against a buggy sender, not a leaked secret.)
 */
export function isTenantTag(slug: string, tag: string): boolean {
    if (!isTenantSlug(slug) || tag.length > 256) return false;
    if (tag === tenantRootTag(slug)) return true;
    const prefix = `${tenantRootTag(slug)}:`;
    if (!tag.startsWith(prefix)) return false;
    const parts = tag.slice(prefix.length).split(":");
    if (parts.length === 1) return TAG_KINDS.has(parts[0]!);
    return parts.length === 2 && SCOPED_TAG_KINDS.has(parts[0]!) && /^[1-9]\d{0,17}$/.test(parts[1]!);
}
