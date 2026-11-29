import { BaseSeeder } from "@adonisjs/lucid/seeders";
import { DateTime } from "luxon";

/** Toman → stored Rial minor units (IRT has 10 minor units per toman). */
function toman(amount: number): number {
    return amount * 10;
}

/**
 * SYSTEM seed — the subscription plan catalog. Required in every environment: tenant provisioning
 * looks plans up by key (`starter` is the default) and `tenants.plan_id` FKs this table. Global table
 * (no RLS), so plain idempotent upserts on `key`, safe to re-run on every deploy. Never creates
 * operators, tenants, or users — the first operator comes from `platform:operator:create`.
 */
export default class PlansSeeder extends BaseSeeder {
    async run() {
        const now = DateTime.utc().toSQL()!;

        const plans = [
            {
                key: "starter",
                name: "Starter",
                sort_order: 10,
                monthly_price: toman(1_500_000),
                yearly_price: toman(1_500_000 * 10),
                db_tier: "shared",
                is_default: true,
                limits: JSON.stringify({
                    max_products: 500,
                    max_storage_bytes: 1_000_000_000,
                    max_orders_per_month: 1000,
                    max_staff: 2,
                }),
            },
            {
                key: "growth",
                name: "Growth",
                sort_order: 20,
                monthly_price: toman(3_500_000),
                yearly_price: toman(3_500_000 * 10),
                db_tier: "shared",
                is_default: false,
                limits: JSON.stringify({
                    max_products: 5000,
                    max_storage_bytes: 10_000_000_000,
                    max_orders_per_month: 20000,
                    max_staff: 10,
                }),
            },
            {
                key: "scale",
                name: "Scale",
                sort_order: 30,
                monthly_price: toman(9_000_000),
                yearly_price: toman(9_000_000 * 10),
                db_tier: "dedicated",
                is_default: false,
                limits: JSON.stringify({
                    max_products: 100000,
                    max_storage_bytes: 200_000_000_000,
                    max_orders_per_month: 1000000,
                    max_staff: 50,
                }),
            },
        ];

        /**
         * Insert-once: a plan that already exists keeps every console-editable field (name, tier,
         * limits, default flag, archive state). Placeholder prices (founder decision 2026-11-28:
         * yearly = 10× monthly, no setup fee) are written on insert, and on re-seed only into a plan
         * still priced at 0 — a founder's real price set in the console is never overwritten. The
         * seeded default only claims `is_default` while no plan is the default, so a re-seed never
         * yields two defaults or trips `plans_archived_not_default_check` on an archived plan.
         */
        const hasDefault = Boolean(await this.client.from("plans").where("is_default", true).first());
        for (const plan of plans) {
            await this.client
                .table("plans")
                .insert({ ...plan, is_default: plan.is_default && !hasDefault, created_at: now, updated_at: now })
                .onConflict("key")
                .merge({
                    monthly_price: this.client.raw(
                        "CASE WHEN plans.monthly_price = 0 THEN EXCLUDED.monthly_price ELSE plans.monthly_price END",
                    ),
                    yearly_price: this.client.raw(
                        "CASE WHEN plans.yearly_price = 0 THEN EXCLUDED.yearly_price ELSE plans.yearly_price END",
                    ),
                });
        }
    }
}
