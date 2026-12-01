import db from "@adonisjs/lucid/services/db";

import { bustAfterCommit } from "#services/cache_invalidation";
import { CacheTags } from "#services/cache_keys";

import type { StorefrontTagKind } from "./tags.js";

/**
 * Time-based storefront changes. A sale window, a deal, a banner or a Composer slide (in the design
 * or on a live content page) opening or closing changes what a shopper sees without any write, so
 * nothing calls `CacheInvalidation`.
 * Every minute the `storefront-boundaries` schedule asks which of those boundaries fell inside
 * `(from, to]`, drops the API's OWN cached entries for them (product lists, details, the deals block,
 * banners, the design: they would otherwise keep the old price for their TTL, and the storefront would
 * re-read that stale answer) and then revalidates exactly the affected storefront tags, so a cached
 * page outlives a boundary by at most about a minute (the web additionally caps catalog entries at the next
 * boundary it can see in a payload; scheduled deals and slides are invisible to it until they open,
 * which is why this sweep exists).
 *
 * Reads run on `postgres_admin` (one query per source across every shop, indexed on the boundary
 * columns) and only produce tags; nothing is written.
 */

/** One shop's boundary hits. */
type Hits = Map<string, Set<StorefrontTagKind>>;

function add(hits: Hits, tenantId: string | number, kinds: StorefrontTagKind[]): void {
    const key = String(tenantId);
    let set = hits.get(key);
    if (!set) {
        set = new Set();
        hits.set(key, set);
    }
    for (const kind of kinds) set.add(kind);
}

/** Rows whose `column` crossed into `(from, to]`. */
function crossed(column: string): string {
    return `(${column} > ? AND ${column} <= ?)`;
}

/**
 * The storefront tags whose content changed by the clock alone in `(from, to]`, per tenant id.
 * Pure read; {@link sweepStorefrontBoundaries} sends them.
 */
export async function boundaryHits(from: Date, to: Date): Promise<Hits> {
    const admin = db.connection("postgres_admin");
    const window = [from.toISOString(), to.toISOString()];
    const hits: Hits = new Map();

    /** A deal starting or ending moves the deals block, every list (price sorts, `on_sale`) and the product. */
    const deals = (await admin
        .from("deals")
        .where("is_active", true)
        .whereRaw(`(${crossed("starts_at")} OR ${crossed("ends_at")})`, [...window, ...window])
        .select("tenant_id", "product_id")) as Array<{ tenant_id: string | number; product_id: string | number }>;
    for (const row of deals) {
        add(hits, row.tenant_id, ["deals", "catalog", "collections", `product:${Number(row.product_id)}`]);
    }

    /** A sale window opening or closing changes the product's price on every card and its page. */
    const sales = (await admin
        .from("products")
        .where("status", "publish")
        .whereNull("deleted_at")
        .whereRaw(`(${crossed("sale_starts_at")} OR ${crossed("sale_ends_at")})`, [...window, ...window])
        .select("tenant_id", "id")) as Array<{ tenant_id: string | number; id: string | number }>;
    for (const row of sales) {
        add(hits, row.tenant_id, ["catalog", "collections", `product:${Number(row.id)}`]);
    }

    /** A variation's own sale window moves its product's price range and the variation price. */
    const variationSales = (await admin
        .from("product_variations as v")
        .join("products as p", "p.id", "v.product_id")
        .where("p.status", "publish")
        .whereNull("p.deleted_at")
        .whereNull("v.deleted_at")
        .whereRaw(`(${crossed("v.sale_starts_at")} OR ${crossed("v.sale_ends_at")})`, [...window, ...window])
        .distinct("v.tenant_id", "v.product_id")) as Array<{ tenant_id: string | number; product_id: string | number }>;
    for (const row of variationSales) {
        add(hits, row.tenant_id, ["catalog", "collections", `product:${Number(row.product_id)}`]);
    }

    /** Legacy placements banners (`GET /storefront/placements`) apply their window per request. */
    const banners = (await admin
        .from("banners")
        .where("is_active", true)
        .whereRaw(`(${crossed("starts_at")} OR ${crossed("ends_at")})`, [...window, ...window])
        .distinct("tenant_id")) as Array<{ tenant_id: string | number }>;
    for (const row of banners) add(hits, row.tenant_id, ["banners"]);

    /** Composer slides carry their own `starts_at` / `ends_at` inside the published document. */
    const slides = (await admin
        .from("storefront_designs as d")
        .join("storefront_design_versions as v", "v.id", "d.published_version_id")
        .whereRaw(`jsonb_path_exists_tz(v.document, ?::jsonpath, jsonb_build_object('from', ?::text, 'to', ?::text), true)`, [
            "$.** ? ((@.starts_at.datetime() > $from.datetime() && @.starts_at.datetime() <= $to.datetime()) || (@.ends_at.datetime() > $from.datetime() && @.ends_at.datetime() <= $to.datetime()))",
            ...window,
        ])
        .distinct("d.tenant_id")) as Array<{ tenant_id: string | number }>;
    for (const row of slides) add(hits, row.tenant_id, ["design"]);

    /**
     * Slides on live content pages carry their windows in the page's published version. Only versions
     * flagged at publish time as holding a slide window (`has_slide_windows`) are scanned, so the
     * sweep never walks every live page body of every shop.
     */
    const pageSlides = (await admin
        .from("shop_pages as p")
        .join("shop_page_versions as v", "v.id", "p.published_version_id")
        .where("v.has_slide_windows", true)
        .where("p.visible", true)
        .whereNull("p.deleted_at")
        .whereRaw(`jsonb_path_exists_tz(v.document, ?::jsonpath, jsonb_build_object('from', ?::text, 'to', ?::text), true)`, [
            "$.** ? ((@.starts_at.datetime() > $from.datetime() && @.starts_at.datetime() <= $to.datetime()) || (@.ends_at.datetime() > $from.datetime() && @.ends_at.datetime() <= $to.datetime()))",
            ...window,
        ])
        .select("p.tenant_id", "p.id")) as Array<{ tenant_id: string | number; id: string | number }>;
    for (const row of pageSlides) add(hits, row.tenant_id, [`page:${Number(row.id)}`]);

    return hits;
}

/**
 * The API cache tags behind a set of storefront kinds. Busting them through `bustAfterCommit` deletes
 * the API's entries first and then notifies the storefront with the mapped kinds (`tags.ts`), so the
 * storefront's re-read can never land on the API's pre-boundary answer.
 */
export function apiTagsForKinds(tenantId: string | number, kinds: Iterable<StorefrontTagKind>): string[] {
    const id = Number(tenantId);
    const tags = new Set<string>();
    for (const kind of kinds) {
        if (kind === "deals") tags.add(CacheTags.merchandisingDeals(id));
        else if (kind === "catalog" || kind === "collections") tags.add(CacheTags.catalogProducts(id));
        else if (kind === "banners") tags.add(CacheTags.storefrontBanners(id));
        else if (kind === "design") tags.add(CacheTags.storefrontDesign(id));
        else if (kind.startsWith("product:")) tags.add(CacheTags.catalogProduct(id, Number(kind.slice("product:".length))));
        else if (kind.startsWith("page:")) tags.add(CacheTags.storefrontPage(id, Number(kind.slice("page:".length))));
    }
    return [...tags];
}

/**
 * Drop the API's cached entries and revalidate every storefront tag a boundary in `(from, to]`
 * touched. Returns the shops notified.
 */
export async function sweepStorefrontBoundaries(from: Date, to: Date): Promise<number> {
    if (to.getTime() <= from.getTime()) return 0;
    const hits = await boundaryHits(from, to);
    for (const [tenantId, kinds] of hits) await bustAfterCommit(apiTagsForKinds(tenantId, kinds));
    return hits.size;
}
