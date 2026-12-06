import type { QueryClientContract } from "@adonisjs/lucid/types/database";

/**
 * Give every live shop that has no subscription row a reviewed-later one (spec §8 step 4). Idempotent
 * — it only touches tenants without a row (`NOT EXISTS` + `ON CONFLICT DO NOTHING`), so running it
 * twice inserts nothing the second time. Rules:
 *
 * - plan = `tenants.plan_id`, monthly, no price override, `auto_invoice = false` (nothing bills
 *   until a founder flips the switch per shop);
 * - archived shops land `canceled` (`canceled_at = archived_at`), everything else `active`;
 * - the period anchors on the shop's creation day-of-month in the billing timezone (capped at 28 so
 *   every month has that day): the latest such date ≤ today, plus one month;
 * - `billing_email` = the lowest-id live shop-admin's email;
 * - one `created` event with `note = 'backfill'`.
 *
 * Returns the number of subscriptions created.
 */
export async function backfillSubscriptions(client: QueryClientContract): Promise<number> {
    const result = await client.rawQuery(`
        WITH tz AS (
            SELECT COALESCE((SELECT timezone FROM billing_settings WHERE id = 1), 'Asia/Tehran') AS tz
        ),
        base AS (
            SELECT t.id AS tenant_id, t.plan_id, t.status, t.archived_at,
                   (now() AT TIME ZONE tz.tz)::date AS today,
                   LEAST(EXTRACT(DAY FROM t.created_at AT TIME ZONE tz.tz)::int, 28) AS anchor
            FROM tenants t CROSS JOIN tz
            WHERE t.deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.tenant_id = t.id)
        ),
        periods AS (
            SELECT b.*,
                   CASE WHEN date_trunc('month', b.today)::date + (b.anchor - 1) <= b.today
                        THEN date_trunc('month', b.today)::date + (b.anchor - 1)
                        ELSE (date_trunc('month', b.today) - interval '1 month')::date + (b.anchor - 1)
                   END AS period_start
            FROM base b
        ),
        ins AS (
            INSERT INTO subscriptions (
                tenant_id, plan_id, status, billing_cycle, current_period_start, current_period_end,
                canceled_at, auto_invoice, billing_email
            )
            SELECT p.tenant_id, p.plan_id,
                   CASE WHEN p.status = 'archived' THEN 'canceled' ELSE 'active' END,
                   'monthly',
                   p.period_start,
                   (p.period_start + interval '1 month')::date,
                   CASE WHEN p.status = 'archived' THEN COALESCE(p.archived_at, now()) END,
                   false,
                   (SELECT a.email FROM users u JOIN accounts a ON a.id = u.account_id
                     WHERE u.tenant_id = p.tenant_id AND u.role = 'owner' AND u.deleted_at IS NULL AND a.email IS NOT NULL
                     ORDER BY u.id LIMIT 1)
            FROM periods p
            ON CONFLICT (tenant_id) DO NOTHING
            RETURNING id, tenant_id, plan_id, status
        )
        INSERT INTO subscription_events (subscription_id, tenant_id, kind, "to", note)
        SELECT id, tenant_id, 'created',
               jsonb_build_object('plan_id', plan_id, 'status', status, 'billing_cycle', 'monthly', 'auto_invoice', false),
               'backfill'
        FROM ins
        RETURNING id
    `);
    return (result.rows as unknown[]).length;
}
