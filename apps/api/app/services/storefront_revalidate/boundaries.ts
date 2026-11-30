import db from "@adonisjs/lucid/services/db";

import { notifyStorefrontKinds } from "./notifier.js";
import type { StorefrontTagKind } from "./tags.js";

/**
 * Time-based storefront changes. A sale window, a deal, a banner or a Composer slide opening or
 * closing changes what a shopper sees without any write, so nothing calls `CacheInvalidation`.
 * Every minute the `storefront-boundaries` schedule asks which of those boundaries fell inside
 * `(from, to]` and revalidates exactly the affected storefront tags, so a cached page outlives a
 * boundary by at most about a minute (the web additionally caps catalog entries at the next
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

    return hits;
}

/** Revalidate every storefront tag a boundary in `(from, to]` touched. Returns the shops notified. */
export async function sweepStorefrontBoundaries(from: Date, to: Date): Promise<number> {
    if (to.getTime() <= from.getTime()) return 0;
    const hits = await boundaryHits(from, to);
    for (const [tenantId, kinds] of hits) notifyStorefrontKinds(tenantId, kinds);
    return hits.size;
}
