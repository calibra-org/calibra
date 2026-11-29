import { BaseSchema } from "@adonisjs/lucid/schema";

const RLS_PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * The shopper account area:
 *
 * - `customers.birth_date` / `gender` — optional personal info the shopper edits on their profile.
 * - `users.email_verified_at` — set only once the shopper opens the one-time link sent to the
 *   address; an unverified email is never written to `users.email`.
 * - `email_verification_tokens` — pending email changes: the address, a SHA-256 digest of the
 *   single-use token, expiry and consumption stamp.
 * - `return_requests` + `return_request_items` — a shopper's return of delivered items, numbered
 *   per tenant (`return` counter), moving requested → approved | rejected → received → refunded
 *   (or cancelled by the shopper while still requested). `photos` holds the object-storage keys of
 *   the shopper's photos; `refund_id` links the refund issued through the regular refund service.
 *
 * Every new table is tenant-scoped with FORCE RLS.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("customers", (table) => {
            table.date("birth_date").nullable();
            table.string("gender", 16).nullable();
        });
        this.schema.raw(`ALTER TABLE "customers" ADD CONSTRAINT "customers_gender_check" CHECK (gender IN ('male', 'female'))`);

        this.schema.alterTable("users", (table) => {
            table.timestamp("email_verified_at", { useTz: true }).nullable();
        });

        this.schema.createTable("email_verification_tokens", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
            table.string("email", 254).notNullable();
            table.string("token_hash", 64).notNullable();
            table.timestamp("expires_at", { useTz: true }).notNullable();
            table.timestamp("used_at", { useTz: true }).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["token_hash"], { indexName: "email_verification_tokens_hash_unique" });
            table.index(["tenant_id", "user_id"], "email_verification_tokens_user_idx");
        });

        this.schema.createTable("return_requests", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("return_number").notNullable();
            table.bigInteger("order_id").unsigned().notNullable().references("id").inTable("orders").onDelete("CASCADE");
            table.bigInteger("customer_id").unsigned().nullable().references("id").inTable("customers").onDelete("SET NULL");
            table.string("status", 16).notNullable().defaultTo("requested");
            table.string("reason", 32).notNullable();
            table.text("description").nullable();
            table.jsonb("photos").notNullable().defaultTo("[]");
            table.text("admin_note").nullable();
            table.bigInteger("refund_id").unsigned().nullable().references("id").inTable("order_refunds").onDelete("SET NULL");
            table.bigInteger("refund_amount_minor").nullable();
            table.bigInteger("decided_by_user_id").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
            table.timestamp("requested_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("decided_at", { useTz: true }).nullable();
            table.timestamp("received_at", { useTz: true }).nullable();
            table.timestamp("refunded_at", { useTz: true }).nullable();
            table.timestamp("cancelled_at", { useTz: true }).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "return_number"], { indexName: "return_requests_number_unique" });
            table.index(["tenant_id", "status", "requested_at"], "return_requests_status_idx");
            table.index(["order_id"], "return_requests_order_idx");
            table.index(["customer_id"], "return_requests_customer_idx");
        });
        this.schema.raw(
            `ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_status_check" CHECK (status IN ('requested', 'approved', 'rejected', 'received', 'refunded', 'cancelled'))`,
        );

        this.schema.createTable("return_request_items", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("return_request_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("return_requests")
                .onDelete("CASCADE");
            table
                .bigInteger("order_line_item_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("order_line_items")
                .onDelete("CASCADE");
            table.integer("quantity").notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["return_request_id"], "return_request_items_request_idx");
            table.index(["order_line_item_id"], "return_request_items_line_idx");
        });
        this.schema.raw(
            `ALTER TABLE "return_request_items" ADD CONSTRAINT "return_request_items_quantity_check" CHECK (quantity > 0)`,
        );

        for (const table of ["email_verification_tokens", "return_requests", "return_request_items"]) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(
                `CREATE POLICY "tenant_isolation" ON "${table}" USING (${RLS_PREDICATE}) WITH CHECK (${RLS_PREDICATE})`,
            );
        }
    }

    async down() {
        this.schema.dropTable("return_request_items");
        this.schema.dropTable("return_requests");
        this.schema.dropTable("email_verification_tokens");
        this.schema.alterTable("users", (table) => {
            table.dropColumn("email_verified_at");
        });
        this.schema.raw(`ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_gender_check"`);
        this.schema.alterTable("customers", (table) => {
            table.dropColumn("gender");
            table.dropColumn("birth_date");
        });
    }
}
