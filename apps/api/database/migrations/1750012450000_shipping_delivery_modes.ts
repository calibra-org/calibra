import { BaseSchema } from "@adonisjs/lucid/schema";

const RLS_PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Frozen copy of the default checkout titles per carrier at the time this migration shipped. The
 * live registry (`#services/shipping/carriers`) may change later; a migration must not.
 */
const CARRIER_TITLES: Record<string, { fa: string; en: string }> = {
    tipax: { fa: "ارسال با تیپاکس", en: "Tipax" },
    post_pishtaz: { fa: "پست پیشتاز", en: "Iran Post — Pishtaz (express)" },
    post_sefareshi: { fa: "پست سفارشی", en: "Iran Post — Sefareshi (registered)" },
    chapar: { fa: "ارسال با چاپار", en: "Chapar" },
    amadast: { fa: "ارسال با آمادست", en: "Amadast" },
    mahex: { fa: "ارسال با ماهکس", en: "Mahex" },
    alopeyk: { fa: "پیک الوپیک", en: "Alopeyk courier" },
    snappbox: { fa: "پیک اسنپ‌باکس", en: "Snapp Box courier" },
    miare: { fa: "پیک میاره", en: "Miare courier" },
};

/** Method `code` → carrier, for shops whose methods were named after their carrier before carriers existed. */
const CODE_TO_CARRIER: Record<string, string> = {
    tipax: "tipax",
    post_pishtaz: "post_pishtaz",
    pishtaz: "post_pishtaz",
    post: "post_pishtaz",
    post_sefareshi: "post_sefareshi",
    sefareshi: "post_sefareshi",
    chapar: "chapar",
    amadast: "amadast",
    mahex: "mahex",
    alopeyk: "alopeyk",
    snappbox: "snappbox",
    snapp_box: "snappbox",
    miare: "miare",
};

const PICKUP_CODES = new Set(["local_pickup", "pickup", "in_store_pickup"]);

/** WooCommerce-style default titles that must never reach a shopper. */
const RAW_DEFAULT_TITLES = new Set(["flat rate", "free shipping", "local pickup", "pickup", "flat", "courier", "post"]);

/**
 * Delivery modes for shipping methods, carrier identity + delivery-estimate inputs, and localized
 * method titles.
 *
 * - `shipping_methods.delivery_mode`: `scheduled` (the shop's own fleet / a courier: the shopper
 *   books a day + time window from the method's delivery slots), `carrier` (Tipax, Iran Post, …: no
 *   slot picker, an estimated delivery window instead) or `pickup` (collected at the shop).
 * - `carrier_code` / `carrier_name`: who delivers (`other` + a free-text name for unlisted ones).
 * - `handling_days` (business days to prepare before dispatch), `dispatch_cutoff` (`HH:MM`; orders
 *   after it count from the next business day) and the default transit range in business days. A
 *   zone instance can override the transit range (`shipping_zone_methods.transit_*`).
 * - `shipping_method_translations`: the checkout title + short description per locale.
 *
 * Backfill: methods with an enabled slot calendar become `scheduled`, pickup codes `pickup`, the rest
 * `carrier`; carriers are inferred from the method code; every method gets fa + en titles, replacing
 * raw defaults such as "Flat rate" with a real name (also written back to `title_default`).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("shipping_methods", (table) => {
            table.string("delivery_mode", 16).notNullable().defaultTo("carrier");
            table.string("carrier_code", 32).nullable();
            table.string("carrier_name", 100).nullable();
            table.integer("handling_days").notNullable().defaultTo(1);
            table.string("dispatch_cutoff", 5).nullable();
            table.integer("transit_min_days").nullable();
            table.integer("transit_max_days").nullable();
        });
        this.schema.raw(
            `ALTER TABLE "shipping_methods" ADD CONSTRAINT "shipping_methods_delivery_mode_check" CHECK (delivery_mode IN ('scheduled', 'carrier', 'pickup'))`,
        );
        this.schema.raw(
            `ALTER TABLE "shipping_methods" ADD CONSTRAINT "shipping_methods_handling_days_check" CHECK (handling_days BETWEEN 0 AND 60)`,
        );
        this.schema.raw(
            `ALTER TABLE "shipping_methods" ADD CONSTRAINT "shipping_methods_transit_check" CHECK ((transit_min_days IS NULL OR transit_min_days BETWEEN 0 AND 60) AND (transit_max_days IS NULL OR transit_max_days BETWEEN 0 AND 60) AND (transit_min_days IS NULL OR transit_max_days IS NULL OR transit_min_days <= transit_max_days))`,
        );

        this.schema.alterTable("shipping_zone_methods", (table) => {
            table.integer("transit_min_days").nullable();
            table.integer("transit_max_days").nullable();
        });
        this.schema.raw(
            `ALTER TABLE "shipping_zone_methods" ADD CONSTRAINT "shipping_zone_methods_transit_check" CHECK ((transit_min_days IS NULL OR transit_min_days BETWEEN 0 AND 60) AND (transit_max_days IS NULL OR transit_max_days BETWEEN 0 AND 60) AND (transit_min_days IS NULL OR transit_max_days IS NULL OR transit_min_days <= transit_max_days))`,
        );

        this.schema.createTable("shipping_method_translations", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("shipping_method_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("shipping_methods")
                .onDelete("CASCADE");
            table.string("locale", 8).notNullable();
            table.string("title", 200).notNullable();
            table.string("description", 500).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["shipping_method_id", "locale"], { indexName: "shipping_method_translations_method_locale_unique" });
        });
        const name = "shipping_method_translations";
        this.schema.raw(
            `ALTER TABLE "${name}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`CREATE INDEX "${name}_tenant_id_idx" ON "${name}" (tenant_id)`);
        this.schema.raw(`ALTER TABLE "${name}" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "${name}" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${name}" USING (${RLS_PREDICATE}) WITH CHECK (${RLS_PREDICATE})`);

        this.defer(async (db) => {
            const methods = (await db
                .from("shipping_methods")
                .select("id", "tenant_id", "code", "title_default", "description_default")) as Array<{
                id: number | string;
                tenant_id: number | string;
                code: string;
                title_default: string;
                description_default: string | null;
            }>;
            const scheduledIds = new Set(
                (
                    (await db.from("delivery_slot_configs").where("enabled", true).select("shipping_method_id")) as Array<{
                        shipping_method_id: number | string;
                    }>
                ).map((row) => String(row.shipping_method_id)),
            );
            const now = new Date();
            for (const method of methods) {
                const code = method.code.toLowerCase();
                const carrier = CODE_TO_CARRIER[code] ?? null;
                let mode = "carrier";
                if (scheduledIds.has(String(method.id))) mode = "scheduled";
                else if (PICKUP_CODES.has(code)) mode = "pickup";

                const defaults = defaultTitles(code, mode, carrier);
                const current = (method.title_default ?? "").trim();
                const isRaw =
                    current.length === 0 || RAW_DEFAULT_TITLES.has(current.toLowerCase()) || current.toLowerCase() === code;
                const fa = isRaw ? defaults.fa : current;
                const en = isRaw || !/[؀-ۿ]/.test(current) ? (isRaw ? defaults.en : current) : defaults.en;

                await db
                    .from("shipping_methods")
                    .where("id", method.id)
                    .update({
                        delivery_mode: mode,
                        carrier_code: mode === "pickup" ? null : carrier,
                        handling_days: mode === "scheduled" ? 0 : 1,
                        transit_min_days: mode === "carrier" ? transitFor(carrier).min : null,
                        transit_max_days: mode === "carrier" ? transitFor(carrier).max : null,
                        title_default: fa,
                    });
                for (const [locale, title] of [
                    ["fa", fa],
                    ["en", en],
                ] as const) {
                    await db
                        .table("shipping_method_translations")
                        .insert({
                            tenant_id: method.tenant_id,
                            shipping_method_id: method.id,
                            locale,
                            title,
                            description: locale === "fa" ? (method.description_default ?? null) : null,
                            created_at: now,
                            updated_at: now,
                        })
                        .onConflict(["shipping_method_id", "locale"])
                        .ignore();
                }
            }
        });
    }

    async down() {
        this.schema.dropTable("shipping_method_translations");
        this.schema.raw(`ALTER TABLE "shipping_zone_methods" DROP CONSTRAINT IF EXISTS "shipping_zone_methods_transit_check"`);
        this.schema.alterTable("shipping_zone_methods", (table) => {
            table.dropColumn("transit_max_days");
            table.dropColumn("transit_min_days");
        });
        for (const constraint of ["delivery_mode_check", "handling_days_check", "transit_check"]) {
            this.schema.raw(`ALTER TABLE "shipping_methods" DROP CONSTRAINT IF EXISTS "shipping_methods_${constraint}"`);
        }
        this.schema.alterTable("shipping_methods", (table) => {
            table.dropColumn("transit_max_days");
            table.dropColumn("transit_min_days");
            table.dropColumn("dispatch_cutoff");
            table.dropColumn("handling_days");
            table.dropColumn("carrier_name");
            table.dropColumn("carrier_code");
            table.dropColumn("delivery_mode");
        });
    }
}

function defaultTitles(code: string, mode: string, carrier: string | null): { fa: string; en: string } {
    if (mode === "pickup") return { fa: "تحویل حضوری", en: "In-store pickup" };
    if (code === "free_shipping") return { fa: "ارسال رایگان", en: "Free shipping" };
    if (carrier && CARRIER_TITLES[carrier]) return CARRIER_TITLES[carrier];
    if (mode === "scheduled") return { fa: "پیک فروشگاه", en: "Shop courier" };
    return { fa: "ارسال عادی", en: "Standard delivery" };
}

/** Typical transit (business days) used when backfilling carrier methods. */
function transitFor(carrier: string | null): { min: number; max: number } {
    if (carrier === "tipax" || carrier === "chapar" || carrier === "mahex" || carrier === "amadast") return { min: 1, max: 3 };
    if (carrier === "post_sefareshi") return { min: 3, max: 7 };
    return { min: 2, max: 5 };
}
