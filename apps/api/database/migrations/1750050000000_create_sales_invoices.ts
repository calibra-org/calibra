import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_DEFAULT = "NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/** Closed sets, mirrored from `#services/sales_invoices/invoice_rules`. */
const KINDS = "'proforma', 'invoice'";
const STATUSES = "'draft', 'open', 'paid', 'cancelled'";
const DISCOUNT_KINDS = "'none', 'percent', 'fixed'";
const SHIPPING_MODES = "'none', 'amount', 'method'";
const LINE_KINDS = "'product', 'custom'";
const ACTOR_KINDS = "'member', 'customer', 'system', 'ai'";
const CREATED_VIA = "'admin', 'mcp'";

/** The legacy tables the new ones reference by `(tenant_id, id)`. */
const TENANT_KEYED = ["customers", "products", "product_variations", "orders", "media"] as const;

/** `orders.created_via` before and after this migration (`1747500000000_create_orders_table.ts`). */
const ORDER_SOURCES_BEFORE = "'checkout','admin','api','import'";
const ORDER_SOURCES_AFTER = "'checkout','admin','api','import','sales_invoice'";

/**
 * Sales invoices and proformas (فاکتور / پیش‌فاکتور), `docs/invoices.md` §2.1.
 *
 * - `sales_invoices` (the document), `sales_invoice_lines` (its rows, drag-ordered by `position`,
 *   unique per document and deferred so a reorder can swap positions in one transaction) and
 *   `sales_invoice_events` (the history). All three are tenant-scoped with ENABLE + FORCE RLS and
 *   composite `(tenant_id, …)` foreign keys, so a row can never point at another shop's customer,
 *   product, variation, order or document.
 * - `UNIQUE (tenant_id, id)` on customers, products, product_variations, orders and media, which the
 *   composite keys need (pre-launch, so building them is cheap).
 * - Nullable references use PostgreSQL 15+'s column-list `ON DELETE SET NULL (col)`, which leaves
 *   `tenant_id` alone. The customer reference is `NO ACTION` (not `RESTRICT`): it still refuses
 *   deleting a customer a document names, but is checked at the end of the statement, so a tenant
 *   delete that cascades to both tables in either order succeeds. The order reference's SET NULL
 *   applies only to unpaid documents: a paid one must keep its `order_id` (lifecycle CHECK), so it
 *   pins its order and an order hard-delete has to remove the document first.
 * - `orders.created_via` accepts `sales_invoice`; `order_coupon_lines` gains `kind` (`coupon` |
 *   `manual`, a document discount is a manual line with no coupon) and `label`.
 *
 * Every money column is `bigint` Rial; the cached totals are rewritten from `@raayti/invoicing` on
 * every content write. Actor columns have no foreign key (the repo's actor-column rule). The buyer
 * name trigram index is created only when `pg_trgm` is installed (same guard as `support_tickets`).
 */
export default class extends BaseSchema {
    private tenantRls(table: string) {
        this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
    }

    async up() {
        for (const table of TENANT_KEYED) {
            this.schema.raw(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_tenant_id_id_unique" UNIQUE (tenant_id, id)`);
        }

        this.schema.raw(`
            CREATE TABLE "sales_invoices" (
                id bigserial PRIMARY KEY,
                tenant_id bigint NOT NULL DEFAULT ${TENANT_DEFAULT} REFERENCES tenants(id) ON DELETE CASCADE,
                kind varchar(12) NOT NULL,
                status varchar(12) NOT NULL DEFAULT 'draft',
                proforma_number bigint NULL,
                invoice_number bigint NULL,
                version integer NOT NULL DEFAULT 1,
                client_ref uuid NOT NULL,
                customer_id bigint NULL,
                customer_created_here boolean NOT NULL DEFAULT false,
                buyer jsonb NOT NULL DEFAULT '{}'::jsonb,
                address jsonb NULL,
                requires_address boolean NOT NULL DEFAULT false,
                currency char(3) NOT NULL DEFAULT 'IRR',
                currency_display char(3) NOT NULL,
                tax_enabled boolean NOT NULL,
                prices_include_tax boolean NOT NULL,
                discount_kind varchar(8) NOT NULL DEFAULT 'none',
                discount_value bigint NOT NULL DEFAULT 0,
                shipping_mode varchar(8) NOT NULL DEFAULT 'none',
                shipping_method_code varchar(64) NULL,
                shipping_title varchar(200) NULL,
                shipping_amount bigint NOT NULL DEFAULT 0,
                subtotal bigint NOT NULL DEFAULT 0,
                line_discount_total bigint NOT NULL DEFAULT 0,
                discount_total bigint NOT NULL DEFAULT 0,
                tax_total bigint NOT NULL DEFAULT 0,
                shipping_total bigint NOT NULL DEFAULT 0,
                grand_total bigint NOT NULL DEFAULT 0,
                notes_customer text NULL,
                notes_internal text NULL,
                validity_hours smallint NOT NULL,
                expires_at timestamptz NULL,
                window_started_at timestamptz NULL,
                reminder_enabled boolean NOT NULL,
                reminder_sent_at timestamptz NULL,
                sms_recipient varchar(16) NULL,
                token_hash bytea NULL,
                token_ciphertext text NULL,
                seller jsonb NULL,
                order_id bigint NULL,
                order_version integer NULL,
                pay_lock_until timestamptz NULL,
                first_viewed_at timestamptz NULL,
                last_viewed_at timestamptz NULL,
                view_count integer NOT NULL DEFAULT 0,
                sent_at timestamptz NULL,
                last_sent_at timestamptz NULL,
                paid_at timestamptz NULL,
                cancelled_at timestamptz NULL,
                cancel_reason varchar(300) NULL,
                created_via varchar(8) NOT NULL DEFAULT 'admin',
                created_by_user_id bigint NULL,
                updated_by_user_id bigint NULL,
                attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT "sales_invoices_tenant_id_unique" UNIQUE (tenant_id, id),
                CONSTRAINT "sales_invoices_client_ref_unique" UNIQUE (tenant_id, client_ref),
                CONSTRAINT "sales_invoices_customer_fk" FOREIGN KEY (tenant_id, customer_id)
                    REFERENCES customers (tenant_id, id),
                CONSTRAINT "sales_invoices_order_fk" FOREIGN KEY (tenant_id, order_id)
                    REFERENCES orders (tenant_id, id) ON DELETE SET NULL (order_id),
                CONSTRAINT "sales_invoices_values_check" CHECK (
                    kind IN (${KINDS}) AND status IN (${STATUSES}) AND created_via IN (${CREATED_VIA})
                    AND currency_display IN ('IRT', 'IRR') AND version >= 1 AND view_count >= 0
                    AND validity_hours BETWEEN 1 AND 720
                    AND (order_version IS NULL OR order_version >= 1)),
                CONSTRAINT "sales_invoices_discount_check" CHECK (
                    discount_kind IN (${DISCOUNT_KINDS}) AND discount_value >= 0
                    AND (discount_kind <> 'none' OR discount_value = 0)
                    AND (discount_kind <> 'percent' OR discount_value <= 10000)),
                CONSTRAINT "sales_invoices_shipping_check" CHECK (
                    shipping_mode IN (${SHIPPING_MODES}) AND shipping_amount >= 0
                    AND requires_address = (shipping_mode <> 'none')),
                CONSTRAINT "sales_invoices_totals_check" CHECK (
                    subtotal >= 0 AND line_discount_total >= 0 AND discount_total >= 0 AND tax_total >= 0
                    AND shipping_total >= 0 AND grand_total >= 0),
                CONSTRAINT "sales_invoices_lifecycle_check" CHECK (
                    (kind <> 'proforma' OR proforma_number IS NOT NULL)
                    AND (status = 'draft' OR (customer_id IS NOT NULL AND (buyer->>'phone') IS NOT NULL))
                    AND (status NOT IN ('open', 'paid')
                        OR (token_hash IS NOT NULL AND expires_at IS NOT NULL AND window_started_at IS NOT NULL))
                    AND (status <> 'paid'
                        OR (kind = 'invoice' AND invoice_number IS NOT NULL AND paid_at IS NOT NULL AND order_id IS NOT NULL))
                    AND (status <> 'draft' OR token_hash IS NULL)
                    AND (status <> 'cancelled' OR cancelled_at IS NOT NULL)
                    AND (NOT requires_address OR status <> 'paid' OR address IS NOT NULL))
            )
        `);
        this.schema.raw(
            `CREATE UNIQUE INDEX "sales_invoices_proforma_number_unique" ON "sales_invoices" (tenant_id, proforma_number) WHERE proforma_number IS NOT NULL`,
        );
        this.schema.raw(
            `CREATE UNIQUE INDEX "sales_invoices_invoice_number_unique" ON "sales_invoices" (tenant_id, invoice_number) WHERE invoice_number IS NOT NULL`,
        );
        this.schema.raw(
            `CREATE UNIQUE INDEX "sales_invoices_token_hash_unique" ON "sales_invoices" (tenant_id, token_hash) WHERE token_hash IS NOT NULL`,
        );
        this.schema.raw(
            `CREATE UNIQUE INDEX "sales_invoices_order_unique" ON "sales_invoices" (tenant_id, order_id) WHERE order_id IS NOT NULL`,
        );
        this.schema.raw(`CREATE INDEX "sales_invoices_status_idx" ON "sales_invoices" (tenant_id, status, created_at DESC)`);
        this.schema.raw(
            `CREATE INDEX "sales_invoices_customer_idx" ON "sales_invoices" (tenant_id, customer_id, created_at DESC)`,
        );
        this.schema.raw(
            `CREATE INDEX "sales_invoices_open_expiry_idx" ON "sales_invoices" (tenant_id, expires_at) WHERE status = 'open'`,
        );
        this.schema.raw(`CREATE INDEX "sales_invoices_creator_idx" ON "sales_invoices" (tenant_id, created_by_user_id)`);
        this.schema.raw(
            `DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
                    CREATE INDEX "sales_invoices_buyer_name_trgm_idx" ON "sales_invoices" USING gin (
                        (coalesce(buyer->>'first_name', '') || ' ' || coalesce(buyer->>'last_name', '')) gin_trgm_ops
                    );
                END IF;
            END $$`,
        );
        this.tenantRls("sales_invoices");

        this.schema.raw(`
            CREATE TABLE "sales_invoice_lines" (
                id bigserial PRIMARY KEY,
                tenant_id bigint NOT NULL DEFAULT ${TENANT_DEFAULT} REFERENCES tenants(id) ON DELETE CASCADE,
                invoice_id bigint NOT NULL,
                position integer NOT NULL,
                kind varchar(8) NOT NULL,
                product_id bigint NULL,
                variation_id bigint NULL,
                variation_id_snapshot bigint NULL,
                name varchar(255) NOT NULL,
                sku varchar(120) NULL,
                unit varchar(24) NULL,
                quantity_milli bigint NOT NULL,
                unit_price bigint NOT NULL,
                discount_kind varchar(8) NOT NULL DEFAULT 'none',
                discount_value bigint NOT NULL DEFAULT 0,
                tax_rate_bp integer NOT NULL,
                catalog_price bigint NULL,
                attributes_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
                note varchar(500) NULL,
                base bigint NOT NULL DEFAULT 0,
                line_discount bigint NOT NULL DEFAULT 0,
                net bigint NOT NULL DEFAULT 0,
                invoice_discount_share bigint NOT NULL DEFAULT 0,
                taxable bigint NOT NULL DEFAULT 0,
                tax bigint NOT NULL DEFAULT 0,
                total bigint NOT NULL DEFAULT 0,
                CONSTRAINT "sales_invoice_lines_tenant_id_unique" UNIQUE (tenant_id, id),
                CONSTRAINT "sales_invoice_lines_position_unique" UNIQUE (tenant_id, invoice_id, position)
                    DEFERRABLE INITIALLY DEFERRED,
                CONSTRAINT "sales_invoice_lines_invoice_fk" FOREIGN KEY (tenant_id, invoice_id)
                    REFERENCES sales_invoices (tenant_id, id) ON DELETE CASCADE,
                CONSTRAINT "sales_invoice_lines_product_fk" FOREIGN KEY (tenant_id, product_id)
                    REFERENCES products (tenant_id, id) ON DELETE SET NULL (product_id),
                CONSTRAINT "sales_invoice_lines_variation_fk" FOREIGN KEY (tenant_id, variation_id)
                    REFERENCES product_variations (tenant_id, id) ON DELETE SET NULL (variation_id),
                CONSTRAINT "sales_invoice_lines_values_check" CHECK (
                    kind IN (${LINE_KINDS}) AND position >= 0
                    AND quantity_milli BETWEEN 1 AND 1000000000
                    AND (kind <> 'product' OR quantity_milli % 1000 = 0)
                    AND unit_price BETWEEN 0 AND 1000000000000
                    AND tax_rate_bp BETWEEN 0 AND 10000
                    AND (catalog_price IS NULL OR catalog_price >= 0)),
                CONSTRAINT "sales_invoice_lines_discount_check" CHECK (
                    discount_kind IN (${DISCOUNT_KINDS}) AND discount_value >= 0
                    AND (discount_kind <> 'none' OR discount_value = 0)
                    AND (discount_kind <> 'percent' OR discount_value <= 10000)),
                CONSTRAINT "sales_invoice_lines_totals_check" CHECK (
                    base >= 0 AND line_discount >= 0 AND net >= 0 AND invoice_discount_share >= 0
                    AND taxable >= 0 AND tax >= 0 AND total >= 0),
                CONSTRAINT "sales_invoice_lines_custom_check" CHECK (
                    kind <> 'custom' OR (product_id IS NULL AND variation_id IS NULL AND variation_id_snapshot IS NULL))
            )
        `);
        this.tenantRls("sales_invoice_lines");

        this.schema.raw(`
            CREATE TABLE "sales_invoice_events" (
                id bigserial PRIMARY KEY,
                tenant_id bigint NOT NULL DEFAULT ${TENANT_DEFAULT} REFERENCES tenants(id) ON DELETE CASCADE,
                invoice_id bigint NOT NULL,
                type varchar(24) NOT NULL,
                version integer NOT NULL,
                actor_kind varchar(10) NOT NULL,
                actor_user_id bigint NULL,
                payload jsonb NOT NULL DEFAULT '{}'::jsonb,
                occurred_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT "sales_invoice_events_invoice_fk" FOREIGN KEY (tenant_id, invoice_id)
                    REFERENCES sales_invoices (tenant_id, id) ON DELETE CASCADE,
                CONSTRAINT "sales_invoice_events_values_check" CHECK (actor_kind IN (${ACTOR_KINDS}) AND version >= 1)
            )
        `);
        this.schema.raw(
            `CREATE INDEX "sales_invoice_events_invoice_idx" ON "sales_invoice_events" (tenant_id, invoice_id, occurred_at DESC)`,
        );
        this.tenantRls("sales_invoice_events");

        this.schema.raw(`ALTER TABLE "orders" DROP CONSTRAINT "orders_created_via_check"`);
        this.schema.raw(
            `ALTER TABLE "orders" ADD CONSTRAINT "orders_created_via_check" CHECK (created_via IN (${ORDER_SOURCES_AFTER}))`,
        );

        this.schema.alterTable("order_coupon_lines", (table) => {
            table.string("kind", 8).notNullable().defaultTo("coupon");
            table.string("label", 120).nullable();
        });
        this.schema.raw(
            `ALTER TABLE "order_coupon_lines" ADD CONSTRAINT "order_coupon_lines_kind_check" CHECK (
                kind IN ('coupon', 'manual') AND (kind <> 'manual' OR coupon_id IS NULL))`,
        );
    }

    async down() {
        this.schema.raw(`ALTER TABLE "order_coupon_lines" DROP CONSTRAINT IF EXISTS "order_coupon_lines_kind_check"`);
        this.schema.alterTable("order_coupon_lines", (table) => {
            table.dropColumn("label");
            table.dropColumn("kind");
        });
        this.schema.raw(`ALTER TABLE "orders" DROP CONSTRAINT "orders_created_via_check"`);
        this.schema.raw(
            `ALTER TABLE "orders" ADD CONSTRAINT "orders_created_via_check" CHECK (created_via IN (${ORDER_SOURCES_BEFORE}))`,
        );
        this.schema.raw(`DROP TABLE IF EXISTS "sales_invoice_events"`);
        this.schema.raw(`DROP TABLE IF EXISTS "sales_invoice_lines"`);
        this.schema.raw(`DROP TABLE IF EXISTS "sales_invoices"`);
        for (const table of TENANT_KEYED) {
            this.schema.raw(`ALTER TABLE "${table}" DROP CONSTRAINT IF EXISTS "${table}_tenant_id_id_unique"`);
        }
    }
}
