import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * The storefront Composer (on-site customizer, spec `apps/web/docs/composer.md`) and the first
 * per-user permission. Every table is tenant-scoped with FORCE RLS like every per-shop table.
 *
 * - `users.is_shop_owner` — the shop's owner (always holds every permission). Backfilled to the
 *   lowest-id live admin of each tenant; provisioning sets it for the owner it creates.
 * - `user_permissions` — grants to staff admins (`design_storefront` today).
 * - `storefront_designs` — the private DRAFT design per tenant × template: the whole document
 *   (theme + every page), an optimistic `draft_revision`, the canonical hash (same-value saves are
 *   no-ops) and the published version pointer (null = never published: shoppers get the template's
 *   default composition).
 * - `storefront_design_versions` — append-only published snapshots, numbered per tenant × template.
 *   A rollback is a new version copying an old one (`source = restore`), so history is never lost.
 * - `composer_handoff_tokens` — one-time, 60-second tokens the admin mints and the shop exchanges
 *   server-side for an editor session. Only the sha256 is stored.
 * - `composer_sessions` — editor sessions (hashed token, 60-minute idle + 8-hour absolute expiry,
 *   revocable), separate from shopper and admin bearer tokens.
 * - `composer_locks` — the soft edit lock, one per tenant × template, live while its heartbeat is
 *   younger than 60 seconds.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("users", (table) => {
            table.boolean("is_shop_owner").notNullable().defaultTo(false);
        });
        this.schema.raw(`
            UPDATE users SET is_shop_owner = true
            WHERE id IN (
                SELECT DISTINCT ON (tenant_id) id FROM users
                WHERE role = 'admin' AND deleted_at IS NULL
                ORDER BY tenant_id, id ASC
            )
        `);

        this.schema.createTable("user_permissions", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
            table.string("permission", 48).notNullable();
            table.bigInteger("granted_by").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["user_id", "permission"], { indexName: "user_permissions_user_permission_unique" });
        });

        this.schema.createTable("storefront_design_versions", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("template_key", 48).notNullable();
            table.integer("number").notNullable();
            table.jsonb("document").notNullable();
            table.specificType("document_hash", "char(64)").notNullable();
            table.string("source", 16).notNullable().defaultTo("publish");
            table
                .bigInteger("restored_from_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("storefront_design_versions")
                .onDelete("SET NULL");
            table.string("note", 200).nullable();
            table.bigInteger("published_by").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "template_key", "number"], { indexName: "storefront_design_versions_number_unique" });
        });
        this.schema.raw(
            `ALTER TABLE "storefront_design_versions" ADD CONSTRAINT "storefront_design_versions_source_check" CHECK (source IN ('publish', 'restore'))`,
        );

        this.schema.createTable("storefront_designs", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("template_key", 48).notNullable();
            table.jsonb("draft").notNullable();
            table.integer("draft_revision").notNullable().defaultTo(0);
            table.specificType("draft_hash", "char(64)").notNullable();
            table.timestamp("draft_updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.bigInteger("draft_updated_by").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
            table
                .bigInteger("published_version_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("storefront_design_versions")
                .onDelete("SET NULL");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "template_key"], { indexName: "storefront_designs_tenant_template_unique" });
        });

        this.schema.createTable("composer_handoff_tokens", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
            table.specificType("token_hash", "char(64)").notNullable().unique();
            table.string("page", 24).notNullable().defaultTo("home");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("expires_at", { useTz: true }).notNullable();
            table.timestamp("consumed_at", { useTz: true }).nullable();
            table.string("consumed_ip", 64).nullable();
        });

        this.schema.createTable("composer_sessions", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
            table.specificType("token_hash", "char(64)").notNullable().unique();
            table.string("template_key", 48).notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("last_seen_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("idle_expires_at", { useTz: true }).notNullable();
            table.timestamp("absolute_expires_at", { useTz: true }).notNullable();
            table.timestamp("revoked_at", { useTz: true }).nullable();
            table.string("revoked_reason", 24).nullable();
            table.specificType("user_agent_hash", "char(64)").nullable();
            table.index(["tenant_id", "user_id"], "composer_sessions_tenant_user_idx");
        });

        this.schema.createTable("composer_locks", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("template_key", 48).notNullable();
            table
                .bigInteger("session_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("composer_sessions")
                .onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
            table.uuid("tab_id").notNullable();
            table.timestamp("acquired_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("heartbeat_at", { useTz: true }).notNullable().defaultTo(this.now());
            table
                .bigInteger("taken_over_from_user_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("users")
                .onDelete("SET NULL");
            table.timestamp("taken_over_at", { useTz: true }).nullable();
            table.unique(["tenant_id", "template_key"], { indexName: "composer_locks_tenant_template_unique" });
        });

        for (const table of [
            "user_permissions",
            "storefront_design_versions",
            "storefront_designs",
            "composer_handoff_tokens",
            "composer_sessions",
            "composer_locks",
        ]) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.dropTable("composer_locks");
        this.schema.dropTable("composer_sessions");
        this.schema.dropTable("composer_handoff_tokens");
        this.schema.dropTable("storefront_designs");
        this.schema.dropTable("storefront_design_versions");
        this.schema.dropTable("user_permissions");
        this.schema.alterTable("users", (table) => {
            table.dropColumn("is_shop_owner");
        });
    }
}
