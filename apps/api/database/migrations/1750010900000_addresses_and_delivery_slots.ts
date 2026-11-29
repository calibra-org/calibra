import { BaseSchema } from "@adonisjs/lucid/schema";

const RLS_PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Address book + delivery time slots.
 *
 * - `customer_addresses` gains the Digikala-style fields a shopper fills once and never retypes:
 *   a label kind (home / work / other — `label` stays the free-text name for "other"), plaque and
 *   unit, the city as a `regions` row (`city_id`, a child of the province in `region_id`; `city`
 *   keeps the display text), nullable `latitude` / `longitude` (the seam for a future map picker
 *   with reverse geocoding — nothing reads them yet) and `last_used_at`, stamped whenever checkout
 *   ships to the address so the next checkout can preselect it.
 * - `delivery_slot_configs` (one per shipping method) + `delivery_slot_windows` (the time windows
 *   of that method, ordered by `position`): the merchant's delivery calendar. Weekdays use Luxon's
 *   numbering (1 = Monday … 7 = Sunday); dates and clock times are Asia/Tehran wall time.
 * - `carts` carry the shopper's pick (`delivery_slot_date` + `delivery_slot_window_id`) until
 *   checkout; `orders` snapshot it with the window's times and surcharge, so a later edit of the
 *   calendar never rewrites what was promised. Capacity counts non-cancelled orders per
 *   (date, window), hence the index.
 *
 * Both new tables are tenant-scoped with FORCE RLS like every per-shop table.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("customer_addresses", (table) => {
            table.string("label_kind", 16).nullable();
            table.string("plaque", 20).nullable();
            table.string("unit", 20).nullable();
            table.bigInteger("city_id").unsigned().nullable().references("id").inTable("regions").onDelete("SET NULL");
            table.double("latitude").nullable();
            table.double("longitude").nullable();
            table.timestamp("last_used_at", { useTz: true }).nullable();
        });
        this.schema.raw(
            `ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_label_kind_check" CHECK (label_kind IS NULL OR label_kind IN ('home', 'work', 'other'))`,
        );

        /** Orders snapshot plaque + unit as their own fields so the packing slip and courier read them as such. */
        this.schema.alterTable("order_addresses", (table) => {
            table.string("plaque", 20).nullable();
            table.string("unit", 20).nullable();
        });

        this.schema.createTable("delivery_slot_configs", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("shipping_method_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("shipping_methods")
                .onDelete("CASCADE");
            table.boolean("enabled").notNullable().defaultTo(false);
            table.jsonb("delivery_days").notNullable().defaultTo(this.raw(`'[1,2,3,4,6,7]'::jsonb`));
            table.integer("lead_time_minutes").notNullable().defaultTo(120);
            table.string("same_day_cutoff", 5).nullable();
            table.integer("days_ahead").notNullable().defaultTo(7);
            table.jsonb("day_surcharges").notNullable().defaultTo(this.raw(`'{}'::jsonb`));
            table.jsonb("closed_dates").notNullable().defaultTo(this.raw(`'[]'::jsonb`));
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());

            table.unique(["tenant_id", "shipping_method_id"], { indexName: "delivery_slot_configs_method_unique" });
        });

        this.schema.createTable("delivery_slot_windows", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("shipping_method_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("shipping_methods")
                .onDelete("CASCADE");
            table.string("starts_at", 5).notNullable();
            table.string("ends_at", 5).notNullable();
            table.integer("capacity").nullable();
            table.bigInteger("surcharge").notNullable().defaultTo(0);
            table.integer("position").notNullable().defaultTo(0);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());

            table.index(["shipping_method_id", "position"], "delivery_slot_windows_method_position_idx");
        });

        for (const name of ["delivery_slot_configs", "delivery_slot_windows"]) {
            this.schema.raw(
                `ALTER TABLE "${name}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`CREATE INDEX "${name}_tenant_id_idx" ON "${name}" (tenant_id)`);
            this.schema.raw(`ALTER TABLE "${name}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${name}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(
                `CREATE POLICY "tenant_isolation" ON "${name}" USING (${RLS_PREDICATE}) WITH CHECK (${RLS_PREDICATE})`,
            );
        }

        this.schema.alterTable("carts", (table) => {
            table.date("delivery_slot_date").nullable();
            table
                .bigInteger("delivery_slot_window_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("delivery_slot_windows")
                .onDelete("SET NULL");
        });

        this.schema.alterTable("orders", (table) => {
            table.date("delivery_slot_date").nullable();
            table
                .bigInteger("delivery_slot_window_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("delivery_slot_windows")
                .onDelete("SET NULL");
            table.string("delivery_slot_starts_at", 5).nullable();
            table.string("delivery_slot_ends_at", 5).nullable();
            table.bigInteger("delivery_slot_surcharge").notNullable().defaultTo(0);
            table.index(["tenant_id", "delivery_slot_date", "delivery_slot_window_id"], "orders_delivery_slot_idx");
        });
    }

    async down() {
        this.schema.alterTable("orders", (table) => {
            table.dropIndex(["tenant_id", "delivery_slot_date", "delivery_slot_window_id"], "orders_delivery_slot_idx");
            table.dropColumn("delivery_slot_surcharge");
            table.dropColumn("delivery_slot_ends_at");
            table.dropColumn("delivery_slot_starts_at");
            table.dropColumn("delivery_slot_window_id");
            table.dropColumn("delivery_slot_date");
        });
        this.schema.alterTable("carts", (table) => {
            table.dropColumn("delivery_slot_window_id");
            table.dropColumn("delivery_slot_date");
        });
        this.schema.dropTable("delivery_slot_windows");
        this.schema.dropTable("delivery_slot_configs");
        this.schema.alterTable("order_addresses", (table) => {
            table.dropColumn("unit");
            table.dropColumn("plaque");
        });
        this.schema.raw(`ALTER TABLE "customer_addresses" DROP CONSTRAINT IF EXISTS "customer_addresses_label_kind_check"`);
        this.schema.alterTable("customer_addresses", (table) => {
            table.dropColumn("last_used_at");
            table.dropColumn("longitude");
            table.dropColumn("latitude");
            table.dropColumn("city_id");
            table.dropColumn("unit");
            table.dropColumn("plaque");
            table.dropColumn("label_kind");
        });
    }
}
