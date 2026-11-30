import db from "@adonisjs/lucid/services/db";

import { CacheInvalidation } from "#services/cache_invalidation";

/**
 * Only rows whose price can move with the clock alone: a sale window, or any deal. Everything else
 * is stamped by the write triggers (see migration `1750015000000`).
 */
const DRIFT_SQL = `
UPDATE products p
   SET current_price = calibra_product_current_price(p.id, p.regular_price, p.sale_price, p.sale_starts_at, p.sale_ends_at)
 WHERE p.deleted_at IS NULL
   AND (p.sale_starts_at IS NOT NULL OR p.sale_ends_at IS NOT NULL OR EXISTS (SELECT 1 FROM deals d WHERE d.product_id = p.id))
   AND p.current_price IS DISTINCT FROM calibra_product_current_price(p.id, p.regular_price, p.sale_price, p.sale_starts_at, p.sale_ends_at)
RETURNING p.tenant_id, p.id`;

/**
 * Re-stamps `products.current_price` where a sale window or a deal opened or closed since the last
 * run (time cannot fire a trigger), across every shop in one statement on the admin connection, then
 * busts each touched shop's product caches so sorted / filtered lists follow. Returns the number of
 * products re-stamped per tenant id.
 */
export async function restampDriftedListingPrices(): Promise<Map<number, number>> {
    const result = await db.connection("postgres_admin").rawQuery(DRIFT_SQL);
    const rows = (result.rows ?? []) as Array<{ tenant_id: number | string; id: number | string }>;
    const byTenant = new Map<number, number[]>();
    for (const row of rows) {
        const tenantId = Number(row.tenant_id);
        const ids = byTenant.get(tenantId) ?? [];
        ids.push(Number(row.id));
        byTenant.set(tenantId, ids);
    }
    const counts = new Map<number, number>();
    for (const [tenantId, ids] of byTenant) {
        await CacheInvalidation.productsChanged(tenantId, ids);
        counts.set(tenantId, ids.length);
    }
    return counts;
}
