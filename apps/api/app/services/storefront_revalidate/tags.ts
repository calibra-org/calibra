/**
 * The storefront (web) cache tag vocabulary and the mapping from the API's own cache tags to it.
 * Pure: no I/O, so the whole mapping is unit-tested.
 *
 * Web tags are keyed by the shop slug (immutable, URL-safe, identical for subdomains and custom
 * domains): `t:{slug}` (everything of that shop) and `t:{slug}:{kind}` / `t:{slug}:{kind}:{id}`.
 * The web receiver accepts a tag only when it equals `t:{slug}` or matches
 * `^t:{slug}:[a-z-]+(:[A-Za-z0-9_-]{1,64})?$` for the slug named in the signed body
 * (`apps/web/docs/performance.md` §8.5), so every tag built here satisfies that pattern.
 */

/** A per-kind web tag suffix: `catalog`, `product:812`, `reviews:812`, … (no slug). */
export type StorefrontTagKind =
    | "tenant"
    | "design"
    | "catalog"
    | "categories"
    | "taxonomy"
    | "deals"
    | "collections"
    | "shipping"
    | "pages"
    | "pagerefs"
    | "sitemap"
    | "posts"
    | "postindex"
    | "postrefs"
    | "posttax"
    | `product:${number}`
    | `reviews:${number}`
    | `page:${number}`
    | `post:${number}`
    | "recs"
    | `recs:${number}`;

/** What one write asks the storefront to drop: the whole shop, or a set of kinds. */
export interface StorefrontChange {
    /** Purge every entry of the shop (bare `t:{slug}`): template, status, domain, plan changes. */
    purge: boolean;
    kinds: Set<StorefrontTagKind>;
}

/** A shop slug as provisioning allows it (`[a-z0-9-]`, 2–40, no leading/trailing dash). */
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;

/** Kind suffix the receiver accepts (`kind` or `kind:id`). */
const KIND = /^[a-z-]+(?::[A-Za-z0-9_-]{1,64})?$/;

export function isValidShopSlug(slug: string): boolean {
    return SLUG.test(slug);
}

/** `t:{slug}` — the "purge this shop" tag every storefront entry carries. */
export function shopTag(slug: string): string {
    if (!isValidShopSlug(slug)) throw new Error(`invalid shop slug for a storefront tag: ${JSON.stringify(slug)}`);
    return `t:${slug}`;
}

/** `t:{slug}:{kind}`. Throws on a slug or kind the receiver would refuse. */
export function kindTag(slug: string, kind: StorefrontTagKind): string {
    if (!KIND.test(kind)) throw new Error(`invalid storefront tag kind: ${JSON.stringify(kind)}`);
    return `${shopTag(slug)}:${kind}`;
}

/**
 * API cache tag (without its `t{id}:` tenant segment) → the storefront kinds it stands for. API
 * tags that no storefront page reads (admin reports, customers, settings groups, regional
 * insights) map to nothing, so an admin-only write never reaches the web.
 */
function kindsForApiTag(rest: string): StorefrontTagKind[] {
    switch (rest) {
        /** Every list, rail, count, facet; collection pages show product counts and members. */
        case "catalog:products":
            return ["catalog", "collections"];
        case "catalog:categories":
            return ["categories"];
        case "catalog:taxonomy":
            return ["taxonomy"];
        case "shipping:zones":
            return ["shipping"];
        /** The money config and the tenant profile + branding are both the web's `tenant` entries. */
        case "currency:config":
        case "storefront:tenant":
            return ["tenant"];
        case "storefront:design":
            return ["design"];
        case "storefront:pages":
            return ["pages"];
        case "storefront:pagerefs":
            return ["pagerefs"];
        case "storefront:sitemap":
            return ["sitemap"];
        /** The blog: every list and count, the signed index, embedded refs, the taxonomy. */
        case "storefront:posts":
            return ["posts"];
        case "storefront:postindex":
            return ["postindex"];
        case "storefront:postrefs":
            return ["postrefs"];
        case "storefront:posttax":
            return ["posttax"];
        case "merchandising:collections":
            return ["collections"];
        case "merchandising:deals":
            return ["deals"];
        /** Neighbour lists (§6.4): the web applies these with stale-while-revalidate once it reads them. */
        case "recs:all":
            return ["recs"];
        default:
            break;
    }
    const product = /^catalog:product:(\d+)$/.exec(rest);
    if (product) return [`product:${Number(product[1])}`];
    const reviews = /^catalog:reviews:(\d+)$/.exec(rest);
    if (reviews) return [`reviews:${Number(reviews[1])}`];
    const recs = /^recs:product:(\d+)$/.exec(rest);
    if (recs) return [`recs:${Number(recs[1])}`];
    const page = /^storefront:page:(\d+)$/.exec(rest);
    if (page) return [`page:${Number(page[1])}`];
    const post = /^storefront:post:(\d+)$/.exec(rest);
    if (post) return [`post:${Number(post[1])}`];
    return [];
}

/**
 * Group the API tags of one bust by tenant and translate them to storefront kinds. Tags without a
 * `t{id}:` tenant segment (`tenant:registry`, `global:…`) are skipped: the web never shares an
 * entry between shops, so there is nothing tenant-less to drop.
 */
export function storefrontKindsByTenant(apiTags: Iterable<string>): Map<string, Set<StorefrontTagKind>> {
    const out = new Map<string, Set<StorefrontTagKind>>();
    for (const tag of apiTags) {
        const match = /^t(\d+):(.+)$/.exec(tag);
        if (!match) continue;
        const kinds = kindsForApiTag(match[2]!);
        if (kinds.length === 0) continue;
        const tenantId = match[1]!;
        let set = out.get(tenantId);
        if (!set) {
            set = new Set();
            out.set(tenantId, set);
        }
        for (const kind of kinds) set.add(kind);
    }
    return out;
}

/**
 * The wire tags for one coalesced change of one shop, sorted for a stable body. A purge sends the
 * bare shop tag alone (it covers every kind). More than `maxTags` kinds (a bulk import's per-product
 * tags) also collapse to a purge: one cheap shop purge beats a body the receiver must walk.
 */
export function wireTags(slug: string, change: StorefrontChange, maxTags: number): string[] {
    if (change.purge || change.kinds.size > maxTags) return [shopTag(slug)];
    return [...change.kinds].map((kind) => kindTag(slug, kind)).sort();
}
