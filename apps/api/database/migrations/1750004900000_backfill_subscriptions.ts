import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Data step for the billing rollout: every existing live shop gets a subscription with
 * `auto_invoice = false`. Idempotent, so re-running it never duplicates a row. `down` is a no-op:
 * the tables are dropped by their own migrations.
 *
 * The SQL is frozen as it stood when this migration was written (credentials still on `users`), not
 * imported from `#services/platform/subscription_backfill`: that service follows the live schema,
 * and a later schema change must never break a fresh database replaying this step.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await db.rawQuery(`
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
                   (SELECT u.email FROM users u
                     WHERE u.tenant_id = p.tenant_id AND u.role = 'admin' AND u.deleted_at IS NULL AND u.email IS NOT NULL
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
        });
    }

    async down() {}
}
