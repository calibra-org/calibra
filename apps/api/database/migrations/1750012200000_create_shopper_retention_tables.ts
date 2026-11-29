import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Shopper-retention features, every table tenant-scoped with FORCE RLS like every per-shop table:
 *
 * - `cart_saved_items` — the cart's "next purchase" (save for later) list. Hangs off the cart row,
 *   so a guest's list rides the `cart_token` cookie and folds into the shopper's cart on sign-in
 *   exactly like the cart lines do. One row per (cart, product, variation); the unit price at save
 *   time is kept so the storefront can say "the price changed" before moving it back.
 * - `wishlists` + `wishlist_items` — a customer's named lists. Exactly one default list
 *   ("favourites", the heart) per customer; custom list names are unique per customer
 *   (case-insensitive). A product appears at most once per list.
 * - `recently_viewed_products` — the last product views of a signed-in customer, one row per
 *   (customer, product) bumped on every view; the API keeps only the newest N per customer.
 * - `product_alerts` — "tell me when it's back" / "tell me when it's cheaper" subscriptions per
 *   (shopper, product, variation, type). A shopper is a customer, or a guest identified by email.
 *   At most one ACTIVE alert per shopper + variant + type; fulfilled / cancelled rows are kept as
 *   history so a later subscription starts fresh. `token` is the unsubscribe secret.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("cart_saved_items", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("cart_id").unsigned().notNullable().references("id").inTable("carts").onDelete("CASCADE");
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table
                .bigInteger("variation_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("product_variations")
                .onDelete("CASCADE");
            table.integer("quantity").notNullable().defaultTo(1);
            table.bigInteger("price_snapshot").nullable();
            table.jsonb("attributes_snapshot").notNullable().defaultTo("{}");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["cart_id"], "cart_saved_items_cart_id_idx");
        });
        this.schema.raw(
            `CREATE UNIQUE INDEX "cart_saved_items_cart_product_variation_unique" ON "cart_saved_items" (cart_id, product_id, COALESCE(variation_id, 0))`,
        );
        this.schema.raw(`ALTER TABLE "cart_saved_items" ADD CONSTRAINT "cart_saved_items_quantity_check" CHECK (quantity > 0)`);

        this.schema.createTable("wishlists", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("customer_id").unsigned().notNullable().references("id").inTable("customers").onDelete("CASCADE");
            table.string("name", 80).notNullable();
            table.boolean("is_default").notNullable().defaultTo(false);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["customer_id"], "wishlists_customer_id_idx");
        });
        this.schema.raw(`CREATE UNIQUE INDEX "wishlists_customer_default_unique" ON "wishlists" (customer_id) WHERE is_default`);
        this.schema.raw(`CREATE UNIQUE INDEX "wishlists_customer_name_unique" ON "wishlists" (customer_id, lower(name))`);

        this.schema.createTable("wishlist_items", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("wishlist_id").unsigned().notNullable().references("id").inTable("wishlists").onDelete("CASCADE");
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table
                .bigInteger("variation_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("product_variations")
                .onDelete("SET NULL");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["wishlist_id", "product_id"], { indexName: "wishlist_items_list_product_unique" });
            table.index(["product_id"], "wishlist_items_product_id_idx");
        });

        this.schema.createTable("recently_viewed_products", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("customer_id").unsigned().notNullable().references("id").inTable("customers").onDelete("CASCADE");
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table.timestamp("viewed_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["customer_id", "product_id"], { indexName: "recently_viewed_customer_product_unique" });
            table.index(["customer_id", "viewed_at"], "recently_viewed_customer_viewed_idx");
        });

        this.schema.createTable("product_alerts", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("customer_id").unsigned().nullable().references("id").inTable("customers").onDelete("CASCADE");
            table.string("email", 254).nullable();
            table.string("phone", 32).nullable();
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table
                .bigInteger("variation_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("product_variations")
                .onDelete("CASCADE");
            table.string("type", 16).notNullable();
            table.jsonb("channels").notNullable().defaultTo('["sms"]');
            table.bigInteger("target_price").nullable();
            table.bigInteger("baseline_price").nullable();
            table.string("status", 16).notNullable().defaultTo("active");
            table.string("token", 40).notNullable();
            table.string("locale", 8).notNullable().defaultTo("fa");
            table.bigInteger("notified_price").nullable();
            table.timestamp("fulfilled_at", { useTz: true }).nullable();
            table.timestamp("cancelled_at", { useTz: true }).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["token"], { indexName: "product_alerts_token_unique" });
            table.index(["product_id", "status"], "product_alerts_product_status_idx");
            table.index(["customer_id"], "product_alerts_customer_id_idx");
        });
        this.schema.raw(
            `ALTER TABLE "product_alerts" ADD CONSTRAINT "product_alerts_type_check" CHECK (type IN ('back_in_stock', 'price_drop'))`,
        );
        this.schema.raw(
            `ALTER TABLE "product_alerts" ADD CONSTRAINT "product_alerts_status_check" CHECK (status IN ('active', 'fulfilled', 'cancelled'))`,
        );
        this.schema.raw(
            `ALTER TABLE "product_alerts" ADD CONSTRAINT "product_alerts_shopper_check" CHECK (customer_id IS NOT NULL OR email IS NOT NULL)`,
        );
        this.schema.raw(
            `CREATE UNIQUE INDEX "product_alerts_active_customer_unique" ON "product_alerts" (tenant_id, customer_id, product_id, COALESCE(variation_id, 0), type) WHERE status = 'active' AND customer_id IS NOT NULL`,
        );
        this.schema.raw(
            `CREATE UNIQUE INDEX "product_alerts_active_guest_unique" ON "product_alerts" (tenant_id, lower(email), product_id, COALESCE(variation_id, 0), type) WHERE status = 'active' AND customer_id IS NULL`,
        );

        for (const table of ["cart_saved_items", "wishlists", "wishlist_items", "recently_viewed_products", "product_alerts"]) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.dropTable("product_alerts");
        this.schema.dropTable("recently_viewed_products");
        this.schema.dropTable("wishlist_items");
        this.schema.dropTable("wishlists");
        this.schema.dropTable("cart_saved_items");
    }
}
