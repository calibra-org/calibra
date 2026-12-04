import db from "@adonisjs/lucid/services/db";
import { createHash } from "node:crypto";

import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Scheduling and retention of the recommendation jobs (`docs/recommendations.md` §5.5, §6.4, D22).
 * The jobs run on their own `recs` queue, consumed only by the `recs-worker` container (same image,
 * concurrency 1), so a long night never holds a slot of the main worker. Every per-shop body runs
 * under `forEachTenant` on the `raayti_app` role: row-level security applies, and every statement
 * also names the tenant.
 */

/** The queue only the `recs-worker` service consumes (`node ace queue:work --queue=recs --concurrency=1`). */
export const RECS_QUEUE = "recs";

/** The nightly spread: `recs-dispatch` runs at 03:30 Tehran and staggers shops over 180 minutes (→ 06:30). */
export const DISPATCH_SPREAD_MINUTES = 180;

/** Retention (§5.5). */
export const REC_EVENTS_RETENTION_DAYS = 90;
export const PRICE_HISTORY_RETENTION_DAYS = 180;
/** Aggregated search terms are kept 13 months (§5.5). */
export const SEARCH_TERMS_RETENTION_DAYS = 395;

/** A shop's fixed offset into the night, in minutes (`hash(tenant) % 180`): stable from night to night. */
export function dispatchOffsetMinutes(tenantId: bigint | number): number {
    const digest = createHash("sha256")
        .update(`raayti-recs-dispatch:${String(tenantId)}`)
        .digest();
    return digest.readUInt32BE(0) % DISPATCH_SPREAD_MINUTES;
}

/** The shops the night works for: live tenants only (suspended / archived shops serve no storefront). */
export async function activeTenantIds(): Promise<bigint[]> {
    const rows = (await db
        .connection("postgres_admin")
        .from("tenants")
        .whereNull("deleted_at")
        .where("status", "active")
        .orderBy("id", "asc")
        .select("id")) as Array<{ id: number | string }>;
    return rows.map((row) => BigInt(row.id));
}

export interface PruneResult {
    recEvents: number;
    priceChanges: number;
    productStats: number;
    searchTerms: number;
}

/**
 * The current shop's retention pass (RLS-scoped): `rec_events` older than 90 days; price-history rows
 * older than 180 days, except each product's newest row before the cutoff (the price in effect at the
 * cutoff, which a reference window may still start from); stats of soft-deleted products; aggregated
 * search terms older than 13 months.
 */
export async function pruneShopRecs(now: Date = new Date()): Promise<PruneResult> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    const events = await trx.rawQuery<{ rowCount: number }>(
        `DELETE FROM rec_events WHERE tenant_id = ? AND occurred_at < ?::timestamptz - interval '${REC_EVENTS_RETENTION_DAYS} days'`,
        [tenant, now],
    );
    const prices = await trx.rawQuery<{ rowCount: number }>(
        `DELETE FROM product_price_changes c
          WHERE c.tenant_id = ?
            AND c.changed_at < ?::timestamptz - interval '${PRICE_HISTORY_RETENTION_DAYS} days'
            AND c.changed_at < (SELECT max(k.changed_at) FROM product_price_changes k
                                 WHERE k.tenant_id = c.tenant_id AND k.product_id = c.product_id
                                   AND k.changed_at < ?::timestamptz - interval '${PRICE_HISTORY_RETENTION_DAYS} days')`,
        [tenant, now, now],
    );
    const stats = await trx.rawQuery<{ rowCount: number }>(
        `DELETE FROM product_stats s
          WHERE s.tenant_id = ?
            AND EXISTS (SELECT 1 FROM products p WHERE p.id = s.product_id AND p.deleted_at IS NOT NULL)`,
        [tenant],
    );
    const terms = await trx.rawQuery<{ rowCount: number }>(
        `DELETE FROM search_terms_daily WHERE tenant_id = ? AND day < (?::timestamptz - interval '${SEARCH_TERMS_RETENTION_DAYS} days')::date`,
        [tenant, now],
    );
    return {
        recEvents: events.rowCount ?? 0,
        priceChanges: prices.rowCount ?? 0,
        productStats: stats.rowCount ?? 0,
        searchTerms: terms.rowCount ?? 0,
    };
}
