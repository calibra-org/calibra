import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_DEFAULT = "nullif(current_setting('app.current_tenant', true), '')::bigint";

/** Statuses, priorities and the other closed sets, mirrored from `#services/support/ticket_rules`. */
const STATUSES = "'new', 'open', 'on_hold', 'awaiting_customer', 'solved', 'closed'";
const PRIORITIES = "'low', 'normal', 'high', 'urgent'";
const IMPACTS = "'shop_down', 'feature_broken', 'workaround', 'question'";
const CHANNELS = "'dashboard', 'mcp', 'console', 'email'";
const INCIDENT_STATUSES = "'investigating', 'identified', 'monitoring', 'resolved'";
const FEATURE_STATUSES = "'open', 'planned', 'in_progress', 'shipped', 'declined'";

/**
 * Raayti Support (ticketing) v1, `docs/support.md` §4.
 *
 * Control-plane tables (global, no RLS, read and written by the console over `postgres_admin`,
 * like `platform_leads`): `support_teams` + `support_team_members`, `support_categories` (topics,
 * drag-ordered), `support_sla_policies` (plan tier × priority), `support_business_calendar` (one
 * row; it also remembers which starter seed sets have run, so the system seed never re-adds a row an
 * operator deleted), `support_holidays`, `support_macros`, `support_saved_views`, `support_help_snippets`,
 * `support_incidents` + `support_incident_updates`, `support_feature_requests`,
 * `platform_operator_availability` and `support_stats` (the daily expected-reply medians).
 *
 * Shop tables (tenant-scoped, ENABLE + FORCE RLS, composite `(tenant_id, id)` keys and composite
 * foreign keys like `shop_post_comments`): `support_tickets`, `support_ticket_messages`,
 * `support_ticket_attachments`, `support_ticket_events` (append-only), `support_ticket_participants`,
 * `support_deflections` and `support_incident_subscriptions` (a member's follow of an incident; the
 * spec lists it with the global tables, but members write it from the dashboard under `raayti_app`,
 * so it is tenant-scoped like everything else a shop writes). The console reaches them over
 * `postgres_admin` with an explicit `tenant_id` filter.
 *
 * Ticket numbers come from ONE global sequence (`support_ticket_number_seq`, from 1000), so `#1234`
 * is unambiguous across shops in the console. Actor columns (`requester_user_id`, operator ids)
 * have no foreign keys, like every actor column. `search_text` is the folded subject + public
 * messages; a trigram index is created only when `pg_trgm` is already installed (no extension is
 * created here), otherwise search is `ILIKE` on the folded column.
 */
export default class extends BaseSchema {
    private tenantRls(table: string) {
        this.schema.raw(`ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT ${TENANT_DEFAULT}`);
        this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
    }

    async up() {
        this.schema.createTable("support_teams", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("key", 32).notNullable().unique();
            table.jsonb("name").notNullable();
            table.integer("position").notNullable().defaultTo(0);
            table.boolean("active").notNullable().defaultTo(true);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });

        this.schema.createTable("support_team_members", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("team_id").unsigned().notNullable().references("id").inTable("support_teams").onDelete("CASCADE");
            table
                .bigInteger("platform_user_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("CASCADE");
            table.boolean("is_lead").notNullable().defaultTo(false);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["team_id", "platform_user_id"], { indexName: "support_team_members_team_user_unique" });
            table.index(["platform_user_id"], "support_team_members_user_idx");
        });

        this.schema.createTable("support_categories", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("key", 32).notNullable().unique();
            table.jsonb("name").notNullable();
            table.string("icon", 64).notNullable().defaultTo("life-buoy");
            table.specificType("keywords", "text[]").notNullable().defaultTo("{}");
            table.specificType("route_prefixes", "text[]").notNullable().defaultTo("{}");
            table.jsonb("fields").notNullable().defaultTo("[]");
            table
                .string("default_team", 32)
                .nullable()
                .references("key")
                .inTable("support_teams")
                .onUpdate("CASCADE")
                .onDelete("SET NULL");
            table.string("default_priority", 16).notNullable().defaultTo("normal");
            table.integer("position").notNullable().defaultTo(0);
            table.boolean("active").notNullable().defaultTo(true);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `ALTER TABLE "support_categories" ADD CONSTRAINT "support_categories_priority_check" CHECK (default_priority IN (${PRIORITIES}))`,
        );

        this.schema.createTable("support_sla_policies", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("plan_tier", 32).notNullable();
            table.string("priority", 16).notNullable();
            table.integer("first_response_min").notNullable();
            table.integer("next_response_min").notNullable();
            table.integer("resolution_min").notNullable();
            table.string("clock", 16).notNullable().defaultTo("business");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["plan_tier", "priority"], { indexName: "support_sla_policies_tier_priority_unique" });
        });
        this.schema.raw(
            `ALTER TABLE "support_sla_policies" ADD CONSTRAINT "support_sla_policies_values_check" CHECK (
                priority IN (${PRIORITIES}) AND clock IN ('business', 'calendar')
                AND first_response_min > 0 AND next_response_min > 0 AND resolution_min > 0)`,
        );

        this.schema.createTable("support_business_calendar", (table) => {
            table.smallint("id").notNullable().primary();
            table.string("timezone", 64).notNullable().defaultTo("Asia/Tehran");
            table.integer("utc_offset_minutes").notNullable().defaultTo(210);
            table.jsonb("weekly").notNullable();
            table.string("half_day_end", 5).notNullable().defaultTo("13:00");
            table.integer("starter_seed_version").notNullable().defaultTo(0);
            table.integer("holidays_seeded_through").notNullable().defaultTo(0);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `ALTER TABLE "support_business_calendar" ADD CONSTRAINT "support_business_calendar_singleton" CHECK (id = 1)`,
        );

        this.schema.createTable("support_holidays", (table) => {
            table.bigIncrements("id").notNullable();
            table.date("date").notNullable();
            table.string("title", 160).notNullable();
            table.string("kind", 16).notNullable().defaultTo("custom");
            table.boolean("half_day").notNullable().defaultTo(false);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["date", "title"], { indexName: "support_holidays_date_title_unique" });
        });
        this.schema.raw(
            `ALTER TABLE "support_holidays" ADD CONSTRAINT "support_holidays_kind_check" CHECK (kind IN ('fixed', 'lunar', 'custom'))`,
        );

        this.schema.createTable("support_macros", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("key", 48).nullable().unique();
            table.string("title", 120).notNullable();
            table.text("body").notNullable();
            table
                .string("category_key", 32)
                .nullable()
                .references("key")
                .inTable("support_categories")
                .onUpdate("CASCADE")
                .onDelete("SET NULL");
            table
                .bigInteger("owner_platform_user_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("CASCADE");
            table.jsonb("actions").notNullable().defaultTo("{}");
            table.integer("usage_count").notNullable().defaultTo(0);
            table.integer("position").notNullable().defaultTo(0);
            table.boolean("active").notNullable().defaultTo(true);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["owner_platform_user_id"], "support_macros_owner_idx");
        });

        this.schema.createTable("support_saved_views", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("name", 80).notNullable();
            table
                .bigInteger("owner_platform_user_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("CASCADE");
            table.jsonb("filters").notNullable().defaultTo("{}");
            table.integer("position").notNullable().defaultTo(0);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["owner_platform_user_id"], "support_saved_views_owner_idx");
        });

        this.schema.createTable("support_help_snippets", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("key", 48).nullable().unique();
            table
                .string("category_key", 32)
                .nullable()
                .references("key")
                .inTable("support_categories")
                .onUpdate("CASCADE")
                .onDelete("SET NULL");
            table.string("title", 160).notNullable();
            table.text("body").notNullable();
            table.specificType("keywords", "text[]").notNullable().defaultTo("{}");
            table.string("route_prefix", 120).nullable();
            table.integer("position").notNullable().defaultTo(0);
            table.boolean("active").notNullable().defaultTo(true);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });

        this.schema.createTable("support_incidents", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("title", 160).notNullable();
            table.text("body").notNullable().defaultTo("");
            table.string("status", 16).notNullable().defaultTo("investigating");
            table.specificType("affected_categories", "text[]").notNullable().defaultTo("{}");
            table.timestamp("started_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("resolved_at", { useTz: true }).nullable();
            table.bigInteger("created_by_platform_user_id").unsigned().nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `ALTER TABLE "support_incidents" ADD CONSTRAINT "support_incidents_status_check" CHECK (status IN (${INCIDENT_STATUSES}))`,
        );
        this.schema.raw(
            `ALTER TABLE "support_incidents" ADD CONSTRAINT "support_incidents_resolved_check" CHECK ((status = 'resolved') = (resolved_at IS NOT NULL))`,
        );
        this.schema.raw(
            `CREATE INDEX "support_incidents_active_idx" ON "support_incidents" (started_at DESC) WHERE status <> 'resolved'`,
        );

        this.schema.createTable("support_incident_updates", (table) => {
            table.bigIncrements("id").notNullable();
            table
                .bigInteger("incident_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("support_incidents")
                .onDelete("CASCADE");
            table.string("status", 16).notNullable();
            table.text("body").notNullable();
            table.bigInteger("posted_by_platform_user_id").unsigned().nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["incident_id", "created_at"], "support_incident_updates_incident_idx");
        });
        this.schema.raw(
            `ALTER TABLE "support_incident_updates" ADD CONSTRAINT "support_incident_updates_status_check" CHECK (status IN (${INCIDENT_STATUSES}))`,
        );

        this.schema.createTable("support_feature_requests", (table) => {
            table.bigIncrements("id").notNullable();
            table.string("title", 160).notNullable();
            table.text("body").notNullable().defaultTo("");
            table.string("status", 16).notNullable().defaultTo("open");
            table
                .string("category_key", 32)
                .nullable()
                .references("key")
                .inTable("support_categories")
                .onUpdate("CASCADE")
                .onDelete("SET NULL");
            table.integer("votes_count").notNullable().defaultTo(0);
            table.timestamp("shipped_at", { useTz: true }).nullable();
            table.bigInteger("created_by_platform_user_id").unsigned().nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `ALTER TABLE "support_feature_requests" ADD CONSTRAINT "support_feature_requests_check" CHECK (status IN (${FEATURE_STATUSES}) AND votes_count >= 0)`,
        );

        this.schema.createTable("platform_operator_availability", (table) => {
            table
                .bigInteger("platform_user_id")
                .unsigned()
                .notNullable()
                .primary()
                .references("id")
                .inTable("platform_users")
                .onDelete("CASCADE");
            table.boolean("away").notNullable().defaultTo(false);
            table.timestamp("away_since", { useTz: true }).nullable();
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });

        this.schema.createTable("support_stats", (table) => {
            table.string("priority", 16).notNullable().primary();
            table.integer("median_first_response_min").nullable();
            table.integer("sample_size").notNullable().defaultTo(0);
            table.integer("window_days").notNullable().defaultTo(14);
            table.timestamp("computed_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `ALTER TABLE "support_stats" ADD CONSTRAINT "support_stats_priority_check" CHECK (priority IN (${PRIORITIES}))`,
        );

        this.schema.raw(`CREATE SEQUENCE "support_ticket_number_seq" AS bigint START WITH 1000 MINVALUE 1000`);

        this.schema.createTable("support_tickets", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("number").notNullable();
            table.bigInteger("requester_user_id").unsigned().nullable();
            table.bigInteger("requester_account_id").unsigned().nullable();
            table.string("subject", 120).notNullable();
            table.string("category_key", 32).notNullable().defaultTo("other");
            table.jsonb("fields").notNullable().defaultTo("{}");
            table.jsonb("linked_refs").notNullable().defaultTo("[]");
            table.jsonb("context").notNullable().defaultTo("{}");
            table.string("priority", 16).notNullable().defaultTo("normal");
            table.string("impact", 16).nullable();
            table.string("status", 24).notNullable().defaultTo("new");
            table.timestamp("snoozed_until", { useTz: true }).nullable();
            table.string("team_key", 32).nullable();
            table.bigInteger("assignee_platform_user_id").unsigned().nullable();
            table.bigInteger("last_assignee_platform_user_id").unsigned().nullable();
            table.specificType("tags", "text[]").notNullable().defaultTo("{}");
            table.string("channel", 16).notNullable().defaultTo("dashboard");
            table.boolean("shared_with_shop").notNullable().defaultTo(true);
            table.timestamp("access_granted_until", { useTz: true }).nullable();
            table.timestamp("escalated_at", { useTz: true }).nullable();
            table.timestamp("first_response_due_at", { useTz: true }).nullable();
            table.timestamp("next_response_due_at", { useTz: true }).nullable();
            table.timestamp("resolution_due_at", { useTz: true }).nullable();
            table.timestamp("first_responded_at", { useTz: true }).nullable();
            table.timestamp("sla_paused_since", { useTz: true }).nullable();
            table.integer("sla_paused_minutes").notNullable().defaultTo(0);
            table.timestamp("sla_first_breached_at", { useTz: true }).nullable();
            table.timestamp("sla_next_breached_at", { useTz: true }).nullable();
            table.timestamp("sla_resolution_breached_at", { useTz: true }).nullable();
            table.timestamp("sla_warned_at", { useTz: true }).nullable();
            table.bigInteger("sla_policy_id").unsigned().nullable();
            table.timestamp("last_message_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("last_customer_message_at", { useTz: true }).nullable();
            table.timestamp("last_operator_message_at", { useTz: true }).nullable();
            table.timestamp("awaiting_since", { useTz: true }).nullable();
            table.timestamp("reminded_at", { useTz: true }).nullable();
            table.timestamp("solved_at", { useTz: true }).nullable();
            table.timestamp("closed_at", { useTz: true }).nullable();
            table.integer("reopened_count").notNullable().defaultTo(0);
            table.bigInteger("merged_into_id").unsigned().nullable();
            table.bigInteger("followup_of_id").unsigned().nullable();
            table
                .bigInteger("incident_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("support_incidents")
                .onDelete("SET NULL");
            table
                .bigInteger("feature_request_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("support_feature_requests")
                .onDelete("SET NULL");
            table.smallint("csat_score").nullable();
            table.text("csat_comment").nullable();
            table.timestamp("csat_at", { useTz: true }).nullable();
            table.timestamp("csat_first_at", { useTz: true }).nullable();
            table.bigInteger("csat_operator_id").unsigned().nullable();
            table.boolean("spam").notNullable().defaultTo(false);
            table.timestamp("notify_operators_at", { useTz: true }).nullable();
            table.text("search_text").notNullable().defaultTo("");
            table.integer("version").notNullable().defaultTo(1);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "id"], { indexName: "support_tickets_tenant_id_unique" });
            table.unique(["number"], { indexName: "support_tickets_number_unique" });
            table.index(["tenant_id", "status", "last_message_at"], "support_tickets_tenant_status_idx");
            table.index(["status", "first_response_due_at"], "support_tickets_first_due_idx");
            table.index(["status", "next_response_due_at"], "support_tickets_next_due_idx");
            table.index(["status", "resolution_due_at"], "support_tickets_resolution_due_idx");
            table.index(["assignee_platform_user_id", "status"], "support_tickets_assignee_idx");
            table.index(["tenant_id", "requester_user_id"], "support_tickets_requester_idx");
            table.index(["incident_id"], "support_tickets_incident_idx");
            table.index(["feature_request_id"], "support_tickets_feature_idx");
        });
        this.schema.raw(
            `ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_merged_fk"
             FOREIGN KEY ("tenant_id", "merged_into_id") REFERENCES "support_tickets" ("tenant_id", "id")`,
        );
        this.schema.raw(
            `ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_followup_fk"
             FOREIGN KEY ("tenant_id", "followup_of_id") REFERENCES "support_tickets" ("tenant_id", "id")`,
        );
        this.schema.raw(
            `ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_values_check" CHECK (
                status IN (${STATUSES}) AND priority IN (${PRIORITIES}) AND channel IN (${CHANNELS})
                AND (impact IS NULL OR impact IN (${IMPACTS}))
                AND (csat_score IS NULL OR csat_score BETWEEN 1 AND 3)
                AND sla_paused_minutes >= 0 AND reopened_count >= 0 AND version >= 1)`,
        );
        this.schema.raw(
            `ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_links_check" CHECK (
                (merged_into_id IS NULL OR merged_into_id <> id) AND (followup_of_id IS NULL OR followup_of_id <> id)
                AND (merged_into_id IS NULL OR status = 'closed'))`,
        );
        this.schema.raw(
            `ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_lifecycle_check" CHECK (
                (status NOT IN ('solved', 'closed') OR solved_at IS NOT NULL OR merged_into_id IS NOT NULL)
                AND (status <> 'closed' OR closed_at IS NOT NULL))`,
        );
        this.schema.raw(`ALTER TABLE "support_tickets" ALTER COLUMN number SET DEFAULT nextval('support_ticket_number_seq')`);
        this.schema.raw(`ALTER SEQUENCE "support_ticket_number_seq" OWNED BY "support_tickets"."number"`);
        this.schema.raw(
            `CREATE INDEX "support_tickets_open_snoozed_idx" ON "support_tickets" (snoozed_until) WHERE snoozed_until IS NOT NULL`,
        );
        this.schema.raw(
            `DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
                    CREATE INDEX "support_tickets_search_trgm_idx" ON "support_tickets" USING gin (search_text gin_trgm_ops);
                END IF;
            END $$`,
        );
        this.tenantRls("support_tickets");

        this.schema.createTable("support_ticket_messages", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("ticket_id").unsigned().notNullable();
            table.string("author_kind", 16).notNullable();
            table.bigInteger("author_user_id").unsigned().nullable();
            table.bigInteger("author_platform_user_id").unsigned().nullable();
            table.string("visibility", 16).notNullable().defaultTo("public");
            table.text("body").notNullable();
            table.text("body_text").notNullable();
            table.string("source", 16).notNullable().defaultTo("dashboard");
            table.specificType("mentions", "bigint[]").notNullable().defaultTo("{}");
            table.bigInteger("via_macro_id").unsigned().nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "id"], { indexName: "support_ticket_messages_tenant_id_unique" });
            table
                .foreign(["tenant_id", "ticket_id"], "support_ticket_messages_ticket_fk")
                .references(["tenant_id", "id"])
                .inTable("support_tickets")
                .onDelete("CASCADE");
            table.index(["tenant_id", "ticket_id", "id"], "support_ticket_messages_ticket_idx");
        });
        this.schema.raw(
            `ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "support_ticket_messages_values_check" CHECK (
                author_kind IN ('member', 'operator', 'system') AND visibility IN ('public', 'internal')
                AND source IN (${CHANNELS}, 'system'))`,
        );
        this.schema.raw(
            `ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "support_ticket_messages_internal_check" CHECK (visibility = 'public' OR author_kind = 'operator')`,
        );
        this.schema.raw(
            `ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "support_ticket_messages_author_check" CHECK (
                (author_kind = 'member' AND author_user_id IS NOT NULL AND author_platform_user_id IS NULL)
                OR (author_kind = 'operator' AND author_platform_user_id IS NOT NULL AND author_user_id IS NULL)
                OR (author_kind = 'system' AND author_user_id IS NULL AND author_platform_user_id IS NULL))`,
        );
        this.tenantRls("support_ticket_messages");

        this.schema.createTable("support_ticket_attachments", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("ticket_id").unsigned().nullable();
            table.bigInteger("message_id").unsigned().nullable();
            table.string("disk_key", 255).notNullable().unique();
            table.string("filename", 255).notNullable();
            table.string("mime", 100).notNullable();
            table.bigInteger("size").notNullable();
            table.string("sha256", 64).notNullable();
            table.integer("width").nullable();
            table.integer("height").nullable();
            table.string("uploaded_by_kind", 16).notNullable();
            table.bigInteger("uploaded_by_id").unsigned().notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "id"], { indexName: "support_ticket_attachments_tenant_id_unique" });
            table
                .foreign(["tenant_id", "ticket_id"], "support_ticket_attachments_ticket_fk")
                .references(["tenant_id", "id"])
                .inTable("support_tickets")
                .onDelete("CASCADE");
            table
                .foreign(["tenant_id", "message_id"], "support_ticket_attachments_message_fk")
                .references(["tenant_id", "id"])
                .inTable("support_ticket_messages")
                .onDelete("CASCADE");
            table.index(["tenant_id", "ticket_id"], "support_ticket_attachments_ticket_idx");
            table.index(["message_id"], "support_ticket_attachments_message_idx");
        });
        this.schema.raw(
            `ALTER TABLE "support_ticket_attachments" ADD CONSTRAINT "support_ticket_attachments_values_check" CHECK (
                uploaded_by_kind IN ('member', 'operator') AND size >= 0 AND sha256 ~ '^[0-9a-f]{64}$'
                AND (message_id IS NULL OR ticket_id IS NOT NULL))`,
        );
        this.schema.raw(
            `CREATE INDEX "support_ticket_attachments_pending_idx" ON "support_ticket_attachments" (created_at) WHERE message_id IS NULL`,
        );
        this.tenantRls("support_ticket_attachments");

        this.schema.createTable("support_ticket_events", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("ticket_id").unsigned().notNullable();
            table.string("kind", 32).notNullable();
            table.jsonb("from_value").nullable();
            table.jsonb("to_value").nullable();
            table.string("actor_kind", 16).notNullable();
            table.bigInteger("actor_id").unsigned().nullable();
            table.jsonb("payload").notNullable().defaultTo("{}");
            table.boolean("internal").notNullable().defaultTo(false);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table
                .foreign(["tenant_id", "ticket_id"], "support_ticket_events_ticket_fk")
                .references(["tenant_id", "id"])
                .inTable("support_tickets")
                .onDelete("CASCADE");
            table.index(["tenant_id", "ticket_id", "id"], "support_ticket_events_ticket_idx");
        });
        this.schema.raw(
            `ALTER TABLE "support_ticket_events" ADD CONSTRAINT "support_ticket_events_actor_check" CHECK (actor_kind IN ('member', 'operator', 'system'))`,
        );
        this.tenantRls("support_ticket_events");

        this.schema.createTable("support_ticket_participants", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("ticket_id").unsigned().notNullable();
            table.bigInteger("user_id").unsigned().notNullable();
            table.string("role", 16).notNullable();
            table.bigInteger("last_read_message_id").unsigned().nullable();
            table.boolean("notify_muted").notNullable().defaultTo(false);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table
                .foreign(["tenant_id", "ticket_id"], "support_ticket_participants_ticket_fk")
                .references(["tenant_id", "id"])
                .inTable("support_tickets")
                .onDelete("CASCADE");
            table.unique(["ticket_id", "user_id"], { indexName: "support_ticket_participants_ticket_user_unique" });
            table.index(["tenant_id", "user_id"], "support_ticket_participants_user_idx");
        });
        this.schema.raw(
            `ALTER TABLE "support_ticket_participants" ADD CONSTRAINT "support_ticket_participants_role_check" CHECK (role IN ('requester', 'cc'))`,
        );
        this.tenantRls("support_ticket_participants");

        this.schema.createTable("support_deflections", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable();
            table
                .bigInteger("snippet_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("support_help_snippets")
                .onDelete("SET NULL");
            table
                .bigInteger("incident_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("support_incidents")
                .onDelete("SET NULL");
            table.string("category_key", 32).nullable();
            table.string("query_text", 500).notNullable().defaultTo("");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["tenant_id", "created_at"], "support_deflections_tenant_idx");
            table.index(["created_at"], "support_deflections_created_idx");
        });
        this.tenantRls("support_deflections");

        this.schema.createTable("support_incident_subscriptions", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("incident_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("support_incidents")
                .onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["incident_id", "tenant_id", "user_id"], { indexName: "support_incident_subscriptions_unique" });
        });
        this.tenantRls("support_incident_subscriptions");
    }

    async down() {
        for (const table of [
            "support_incident_subscriptions",
            "support_deflections",
            "support_ticket_participants",
            "support_ticket_events",
            "support_ticket_attachments",
            "support_ticket_messages",
            "support_tickets",
        ]) {
            this.schema.dropTableIfExists(table);
        }
        this.schema.raw(`DROP SEQUENCE IF EXISTS "support_ticket_number_seq"`);
        for (const table of [
            "support_stats",
            "platform_operator_availability",
            "support_feature_requests",
            "support_incident_updates",
            "support_incidents",
            "support_help_snippets",
            "support_saved_views",
            "support_macros",
            "support_holidays",
            "support_business_calendar",
            "support_sla_policies",
            "support_categories",
            "support_team_members",
            "support_teams",
        ]) {
            this.schema.dropTableIfExists(table);
        }
    }
}
