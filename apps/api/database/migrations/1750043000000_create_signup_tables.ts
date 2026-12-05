import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Self-serve signup on raayti.com/signup (PLAN P8.1, design 05 §3.4).
 *
 * - `signup_verifications` — one row per OTP sent to a phone. The code is stored as
 *   `HMAC(APP_KEY, phone + ":" + code)` (a plain sha256 of a 5-digit code is reversed by
 *   enumeration), `attempts` is capped at 5 by a CHECK (a row at 5 is dead), and a verified row
 *   carries the sha256 of its single-use `svt_` verification token. Pruned after 30 days.
 * - `signups` — the funnel and idempotency ledger: one row per `Idempotency-Key`, completed or
 *   failed, with the marketing `ref` (the CTA that brought the visitor). Kept 13 months, so its link
 *   to a pruned verification falls back to null.
 *
 * Both are global control-plane data like `platform_leads` (no `tenant_id`, no RLS), read and written
 * only on the `postgres_admin` connection. IPs and user agents are HMACs keyed by `APP_KEY`.
 *
 * - `signup_handoff_tokens` — the one-time, 120-second code that lands the new owner logged in on
 *   `<slug>.admin.raayti.com`. Tenant-scoped and FORCE RLS exactly like `composer_handoff_tokens`:
 *   minted on `postgres_admin` inside the provisioning transaction, consumed on the tenant request
 *   transaction with an explicit tenant filter, so a code can never be spent under another shop.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("signup_verifications", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("phone", 16).notNullable();
            table.specificType("code_hash", "char(64)").notNullable();
            table.smallint("attempts").notNullable().defaultTo(0);
            table.timestamp("expires_at", { useTz: true }).notNullable();
            table.timestamp("consumed_at", { useTz: true }).nullable();
            table.specificType("verification_token_hash", "char(64)").nullable().unique();
            table.timestamp("token_expires_at", { useTz: true }).nullable();
            table.timestamp("token_consumed_at", { useTz: true }).nullable();
            table.string("ip_hash", 64).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `ALTER TABLE signup_verifications ADD CONSTRAINT signup_verifications_attempts_check CHECK (attempts BETWEEN 0 AND 5)`,
        );
        this.schema.raw(`CREATE INDEX signup_verifications_phone_created_idx ON signup_verifications (phone, created_at DESC)`);
        this.schema.raw(`CREATE INDEX signup_verifications_created_idx ON signup_verifications (created_at)`);

        this.schema.createTable("signups", (table) => {
            table.bigIncrements("id").notNullable();
            table.uuid("idempotency_key").notNullable().unique();
            table
                .bigInteger("verification_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("signup_verifications")
                .onDelete("SET NULL");
            table.string("phone", 16).notNullable();
            table.string("email", 254).nullable();
            table.string("slug", 40).notNullable();
            table.bigInteger("tenant_id").unsigned().nullable().references("id").inTable("tenants").onDelete("SET NULL");
            table.string("status", 16).notNullable();
            table.string("error_code", 48).nullable();
            table.string("ref", 32).nullable();
            table.string("ip_hash", 64).nullable();
            table.string("ua_hash", 64).nullable();
            table.jsonb("utm").nullable();
            table.string("terms_version", 16).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());

            table.index(["phone"], "signups_phone_idx");
            table.index(["tenant_id"], "signups_tenant_idx");
        });
        this.schema.raw(`ALTER TABLE signups ADD CONSTRAINT signups_status_check CHECK (status IN ('completed', 'failed'))`);
        this.schema.raw(`CREATE INDEX signups_status_created_idx ON signups (status, created_at DESC)`);

        this.schema.createTable("signup_handoff_tokens", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
            table.specificType("token_hash", "char(64)").notNullable().unique();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("expires_at", { useTz: true }).notNullable();
            table.timestamp("consumed_at", { useTz: true }).nullable();
            table.string("consumed_ip", 64).nullable();
        });
        this.schema.raw(
            `ALTER TABLE "signup_handoff_tokens" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "signup_handoff_tokens" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "signup_handoff_tokens" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(
            `CREATE POLICY "tenant_isolation" ON "signup_handoff_tokens" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`,
        );
    }

    async down() {
        this.schema.dropTable("signup_handoff_tokens");
        this.schema.dropTable("signups");
        this.schema.dropTable("signup_verifications");
    }
}
