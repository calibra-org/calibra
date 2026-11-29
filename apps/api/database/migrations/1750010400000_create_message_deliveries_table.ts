import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Outbox + delivery ledger for every outbound shopper/merchant message (SMS and email). One row per
 * (message, channel): the messaging engine inserts it `queued`, the `SendMessageJob` moves it to
 * `sent` / `failed` (retrying with backoff in between), and provider delivery reports move a sent
 * SMS to `delivered` / `failed`.
 *
 * - `recipient` keeps the full phone/email because retries need it; every API surface masks it.
 * - `params` holds only non-secret render inputs. Secrets (OTP codes, reset links) live encrypted in
 *   `secret_payload` and are wiped once the row reaches a terminal state.
 * - `idempotency_key` is unique per (tenant, channel), so a replayed event or double-click never
 *   sends twice.
 * - `(provider, provider_message_id)` resolves inbound delivery reports, which carry no tenant.
 *
 * Tenant-scoped with FORCE RLS like every per-shop table.
 */
export default class extends BaseSchema {
    protected tableName = "message_deliveries";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("channel", 8).notNullable();
            table.string("type", 48).notNullable();
            table.string("status", 16).notNullable().defaultTo("queued");
            table.string("recipient", 254).notNullable();
            table.string("locale", 8).notNullable().defaultTo("fa");
            table.string("provider", 32).nullable();
            table.string("template", 120).nullable();
            table.string("subject", 300).nullable();
            table.jsonb("params").notNullable().defaultTo("{}");
            table.text("secret_payload").nullable();
            table.string("idempotency_key", 191).notNullable();
            table.string("entity_kind", 32).nullable();
            table.bigInteger("entity_id").nullable();
            table.integer("attempts").notNullable().defaultTo(0);
            table.integer("max_attempts").notNullable().defaultTo(4);
            table.string("provider_message_id", 120).nullable();
            table.string("provider_status", 64).nullable();
            table.integer("cost").nullable();
            table.string("error_code", 64).nullable();
            table.string("error_message", 500).nullable();
            table.timestamp("next_attempt_at", { useTz: true }).nullable();
            table.timestamp("sent_at", { useTz: true }).nullable();
            table.timestamp("delivered_at", { useTz: true }).nullable();
            table.timestamp("failed_at", { useTz: true }).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());

            table.unique(["tenant_id", "channel", "idempotency_key"], { indexName: "message_deliveries_idempotency_unique" });
            table.index(["tenant_id", "created_at"], "message_deliveries_tenant_created_idx");
            table.index(["entity_kind", "entity_id"], "message_deliveries_entity_idx");
        });

        this.schema.raw(
            `CREATE INDEX "message_deliveries_provider_message_idx" ON "${this.tableName}" (provider, provider_message_id) WHERE provider_message_id IS NOT NULL`,
        );
        this.schema.raw(
            `ALTER TABLE "${this.tableName}" ADD CONSTRAINT "message_deliveries_channel_check" CHECK (channel IN ('sms', 'email'))`,
        );
        this.schema.raw(
            `ALTER TABLE "${this.tableName}" ADD CONSTRAINT "message_deliveries_status_check" CHECK (status IN ('queued', 'sent', 'delivered', 'failed', 'suppressed'))`,
        );
        this.schema.raw(
            `ALTER TABLE "${this.tableName}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "${this.tableName}" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "${this.tableName}" FORCE ROW LEVEL SECURITY`);
        const predicate = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${this.tableName}" USING (${predicate}) WITH CHECK (${predicate})`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
