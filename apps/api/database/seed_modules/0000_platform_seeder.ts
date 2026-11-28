import hash from "@adonisjs/core/services/hash";
import { BaseSeeder } from "@adonisjs/lucid/seeders";
import { DateTime } from "luxon";

/**
 * Control-plane / global seed: subscription plans + a platform operator login. Runs before any
 * tenant is provisioned (tenants FK `plans`). Global tables (no RLS), so plain idempotent upserts.
 *
 * Known dev login for the control-plane: `platform@calibra.dev` / `Passw0rd1!`.
 */
/** Toman → stored Rial minor units (IRT has 10 minor units per toman). */
function toman(amount: number): number {
    return amount * 10;
}

export default class PlatformSeeder extends BaseSeeder {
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
         * Placeholder prices (founder decision 2026-11-28: yearly = 10× monthly, no setup fee) are
         * written on insert, and on re-seed only into a plan still priced at 0 — a founder's real
         * price set in the console is never overwritten.
         */
        for (const plan of plans) {
            await this.client
                .table("plans")
                .insert({ ...plan, created_at: now, updated_at: now })
                .onConflict("key")
                .merge({
                    name: this.client.raw("EXCLUDED.name"),
                    db_tier: this.client.raw("EXCLUDED.db_tier"),
                    is_default: this.client.raw("EXCLUDED.is_default"),
                    limits: this.client.raw("EXCLUDED.limits"),
                    updated_at: this.client.raw("EXCLUDED.updated_at"),
                    monthly_price: this.client.raw(
                        "CASE WHEN plans.monthly_price = 0 THEN EXCLUDED.monthly_price ELSE plans.monthly_price END",
                    ),
                    yearly_price: this.client.raw(
                        "CASE WHEN plans.yearly_price = 0 THEN EXCLUDED.yearly_price ELSE plans.yearly_price END",
                    ),
                });
        }

        const passwordHash = await hash.make("Passw0rd1!");
        await this.client
            .table("platform_users")
            .insert({
                email: "platform@calibra.dev",
                password_hash: passwordHash,
                name: "Platform Owner",
                role: "owner",
                created_at: now,
                updated_at: now,
            })
            .onConflict("email")
            .merge(["name", "role", "updated_at"]);
    }
}
