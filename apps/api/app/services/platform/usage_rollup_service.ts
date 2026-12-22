import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { notSampleOrderSql, notSampleRecordSql } from "#services/samples/sample_kinds";

/** Ops calendar zone — usage days are Tehran days. */
const OPS_TZ = "Asia/Tehran";

/** Same counted-status set as `FleetMetricsService` / admin analytics (inlined compile-time constant). */
const COUNTED_SQL = "('processing','completed','refunded')";

/** Metrics this service owns (overwritten per day). Request metrics are written by `TenantRequestStats`. */
export const ROLLUP_METRICS = ["orders", "gmv", "products", "owners", "members", "storage_bytes"] as const;

/**
 * Nightly per-tenant usage rollup into `tenant_usage_daily` (spec §3.5). For one Tehran day it
 * writes, for every non-deleted tenant:
 *
 *  - `orders` / `gmv` — realized orders and their `grand_total` (minor units) created inside the
 *    day's Tehran bounds, using the same counted statuses as the fleet metrics;
 *  - `products`, `owners` (owner memberships), `members` (every live team membership), `storage_bytes` — point-in-time gauges as of the run
 *    (skipped with `gauges: false`, which the history backfill uses for past days — a gauge read
 *    today says nothing about a day three months ago).
 *
 * Every row is an overwrite (`ON CONFLICT … DO UPDATE SET value = EXCLUDED.value`), and tenants
 * with no activity get explicit zeros, so re-running a day is idempotent and self-correcting.
 * Sample data (`docs/samples.md`) never counts: it is not the shop's own activity.
 * One grouped statement per metric family — no per-tenant queries.
 */
export class UsageRollupService {
    async rollupDay(day: string, options: { gauges?: boolean } = {}): Promise<{ day: string; rows: number }> {
        const start = DateTime.fromISO(day, { zone: OPS_TZ }).startOf("day");
        if (!start.isValid) throw new Error(`usage-rollup: invalid day ${day}`);
        const from = start.toUTC().toISO()!;
        const to = start.plus({ days: 1 }).toUTC().toISO()!;
        const admin = db.connection("postgres_admin");

        const orders = await admin.rawQuery(
            `INSERT INTO tenant_usage_daily (tenant_id, day, metric, value, created_at, updated_at)
             SELECT t.id, :day, m.metric, CASE m.metric WHEN 'orders' THEN COALESCE(o.n, 0) ELSE COALESCE(o.gmv, 0) END, now(), now()
             FROM tenants t
             CROSS JOIN (VALUES ('orders'), ('gmv')) AS m(metric)
             LEFT JOIN (
                 SELECT tenant_id, COUNT(*)::bigint AS n, COALESCE(SUM(grand_total), 0)::bigint AS gmv
                 FROM orders
                 WHERE deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND status IN ${COUNTED_SQL} AND created_at >= :from AND created_at < :to
                 GROUP BY tenant_id
             ) o ON o.tenant_id = t.id
             WHERE t.deleted_at IS NULL
             ON CONFLICT (tenant_id, day, metric) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
            { day, from, to },
        );

        if (options.gauges === false) return { day, rows: Number(orders.rowCount ?? 0) };

        const gauges = await admin.rawQuery(
            `INSERT INTO tenant_usage_daily (tenant_id, day, metric, value, created_at, updated_at)
             SELECT t.id, :day, m.metric,
                    CASE m.metric
                        WHEN 'products' THEN COALESCE(p.n, 0)
                        WHEN 'owners' THEN COALESCE(u.owners, 0)
                        WHEN 'members' THEN COALESCE(u.members, 0)
                        ELSE COALESCE(md.bytes, 0)
                    END,
                    now(), now()
             FROM tenants t
             CROSS JOIN (VALUES ('products'), ('owners'), ('members'), ('storage_bytes')) AS m(metric)
             LEFT JOIN (SELECT tenant_id, COUNT(*)::bigint AS n FROM products WHERE deleted_at IS NULL AND ${notSampleRecordSql("product", "products")} GROUP BY tenant_id) p
                    ON p.tenant_id = t.id
             LEFT JOIN (
                 SELECT tenant_id,
                        COUNT(*) FILTER (WHERE role = 'owner')::bigint AS owners,
                        COUNT(*)::bigint AS members
                 FROM users WHERE role <> 'customer' AND deleted_at IS NULL GROUP BY tenant_id
             ) u
                    ON u.tenant_id = t.id
             LEFT JOIN (SELECT tenant_id, COALESCE(SUM(size_bytes), 0)::bigint AS bytes FROM media WHERE ${notSampleRecordSql("media", "media")} GROUP BY tenant_id) md
                    ON md.tenant_id = t.id
             WHERE t.deleted_at IS NULL
             ON CONFLICT (tenant_id, day, metric) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
            { day },
        );

        return { day, rows: Number(orders.rowCount ?? 0) + Number(gauges.rowCount ?? 0) };
    }

    /** Yesterday + today-so-far (the nightly job's window), in Tehran days. */
    async rollupRecent(now: DateTime = DateTime.now()): Promise<string[]> {
        const today = now.setZone(OPS_TZ).startOf("day");
        const days = [today.minus({ days: 1 }).toISODate()!, today.toISODate()!];
        await this.rollupDay(days[0], { gauges: false });
        await this.rollupDay(days[1]);
        return days;
    }
}
