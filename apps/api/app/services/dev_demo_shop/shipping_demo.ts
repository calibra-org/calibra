import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { CARRIERS, type DeliveryMode, type KnownCarrierCode } from "#services/shipping/carriers";
import { DEFAULT_WORKING_DAYS } from "#services/shipping/delivery_estimate";

/**
 * **LOCAL DEVELOPMENT ONLY.** Realistic shipping for the demo shops, so checkout shows what an
 * Iranian shop really offers instead of one free «Flat rate»:
 *
 * - `electro` (Volta) keeps its own scheduled courier — Tehran & Karaj only, day + window picker —
 *   and gains Tipax and Iran Post Pishtaz everywhere;
 * - `aurora`, `kasra`, `mehr` ship with carriers only (Pishtaz, Tipax / Chapar / Sefareshi / Amadast).
 *
 * Every shop gets two zones — «تهران و کرج» (IR-24 + IR-31, faster transit) and the fallback «سایر
 * استان‌ها» — and the Saturday–Thursday calendar with the Nowruz 1406 holidays. Idempotent: methods
 * are matched by `code`, zone instances by (zone, method); a shop's original catch-all method (the
 * provisioning default) is converted into its Pishtaz method rather than duplicated. Prices are
 * Rial (minor units).
 */

interface DemoZonePrice {
    cost: number;
    transit: [number, number];
}

interface DemoMethod {
    code: string;
    mode: DeliveryMode;
    carrier: KnownCarrierCode | null;
    title: { fa: string; en: string };
    description?: { fa: string; en: string };
    handlingDays: number;
    cutoff: string | null;
    /** Per zone; a missing zone means the method is not offered there. */
    tehran?: DemoZonePrice;
    provinces?: DemoZonePrice;
    /** `free_shipping` threshold (Rial). */
    freeOver?: number;
}

const pishtaz = (tehranCost: number, provincesCost: number): DemoMethod => ({
    code: "post_pishtaz",
    mode: "carrier",
    carrier: "post_pishtaz",
    title: { ...CARRIERS.post_pishtaz.title },
    description: { fa: "تحویل درب منزل در سراسر ایران با کد رهگیری", en: "Door-to-door anywhere in Iran, with tracking" },
    handlingDays: 1,
    cutoff: "14:00",
    tehran: { cost: tehranCost, transit: [2, 3] },
    provinces: { cost: provincesCost, transit: [3, 6] },
});

const tipax = (tehranCost: number, provincesCost: number): DemoMethod => ({
    code: "tipax",
    mode: "carrier",
    carrier: "tipax",
    title: { ...CARRIERS.tipax.title },
    description: { fa: "تحویل سریع و ایمن، مناسب کالای حساس", en: "Fast and insured, good for fragile items" },
    handlingDays: 1,
    cutoff: "13:00",
    tehran: { cost: tehranCost, transit: [1, 2] },
    provinces: { cost: provincesCost, transit: [2, 4] },
});

/** Free delivery by post over an amount in Rial. */
const freeOver = (amount: number): DemoMethod => ({
    code: "free_shipping",
    mode: "carrier",
    carrier: "post_pishtaz",
    title: { fa: "ارسال رایگان با پست پیشتاز", en: "Free shipping (Iran Post Pishtaz)" },
    handlingDays: 1,
    cutoff: "14:00",
    tehran: { cost: 0, transit: [2, 3] },
    provinces: { cost: 0, transit: [3, 6] },
    freeOver: amount,
});

const DEMO_SHIPPING: Record<string, DemoMethod[]> = {
    avan: [pishtaz(550_000, 750_000), tipax(950_000, 1_350_000), freeOver(50_000_000)],
    rozha: [pishtaz(490_000, 690_000), tipax(890_000, 1_250_000), freeOver(30_000_000)],
    khaneno: [tipax(1_200_000, 1_750_000), pishtaz(690_000, 890_000), freeOver(60_000_000)],
    banooch: [pishtaz(490_000, 690_000), tipax(850_000, 1_190_000), freeOver(20_000_000)],
    zarnab: [tipax(1_500_000, 1_900_000)],
    honarkade: [tipax(1_100_000, 1_600_000), pishtaz(690_000, 890_000), freeOver(50_000_000)],
    hamechiz: [pishtaz(550_000, 750_000), tipax(950_000, 1_350_000), freeOver(40_000_000)],
    electro: [
        {
            code: "courier",
            mode: "scheduled",
            carrier: null,
            title: { fa: "پیک ولتا", en: "Volta courier" },
            description: { fa: "پیک‌های خود ولتا، فقط تهران و کرج", en: "Volta’s own couriers, Tehran & Karaj only" },
            handlingDays: 0,
            cutoff: null,
            tehran: { cost: 490_000, transit: [0, 0] },
        },
        tipax(1_200_000, 1_650_000),
        pishtaz(690_000, 890_000),
        {
            code: "free_shipping",
            mode: "carrier",
            carrier: "post_pishtaz",
            title: { fa: "ارسال رایگان با پست پیشتاز", en: "Free shipping (Iran Post Pishtaz)" },
            handlingDays: 1,
            cutoff: "14:00",
            tehran: { cost: 0, transit: [2, 3] },
            provinces: { cost: 0, transit: [3, 6] },
            freeOver: 300_000_000,
        },
    ],
    aurora: [tipax(950_000, 1_350_000), pishtaz(590_000, 790_000)],
    kasra: [
        pishtaz(550_000, 750_000),
        {
            code: "chapar",
            mode: "carrier",
            carrier: "chapar",
            title: { ...CARRIERS.chapar.title },
            handlingDays: 1,
            cutoff: "15:00",
            tehran: { cost: 850_000, transit: [1, 2] },
            provinces: { cost: 1_150_000, transit: [2, 4] },
        },
        {
            code: "free_shipping",
            mode: "carrier",
            carrier: "post_pishtaz",
            title: { fa: "ارسال رایگان با پست پیشتاز", en: "Free shipping (Iran Post Pishtaz)" },
            handlingDays: 1,
            cutoff: "14:00",
            tehran: { cost: 0, transit: [2, 3] },
            provinces: { cost: 0, transit: [3, 6] },
            freeOver: 25_000_000,
        },
    ],
    mehr: [
        pishtaz(560_000, 760_000),
        {
            code: "post_sefareshi",
            mode: "carrier",
            carrier: "post_sefareshi",
            title: { ...CARRIERS.post_sefareshi.title },
            description: { fa: "اقتصادی‌ترین روش، تحویل در دفتر یا درب منزل", en: "The most economical option" },
            handlingDays: 2,
            cutoff: "12:00",
            tehran: { cost: 380_000, transit: [3, 5] },
            provinces: { cost: 480_000, transit: [4, 8] },
        },
        {
            code: "amadast",
            mode: "carrier",
            carrier: "amadast",
            title: { ...CARRIERS.amadast.title },
            handlingDays: 1,
            cutoff: "13:00",
            tehran: { cost: 790_000, transit: [1, 1] },
            provinces: { cost: 990_000, transit: [2, 3] },
        },
    ],
};

/** Nowruz 1406 (۲۹ اسفند ۱۴۰۵ – ۴ فروردین ۱۴۰۶) and ۱۲–۱۳ فروردین. */
const DEMO_HOLIDAYS = ["2027-03-20", "2027-03-21", "2027-03-22", "2027-03-23", "2027-03-24", "2027-04-01", "2027-04-02"];

export const DEMO_SHIPPING_SLUGS = Object.keys(DEMO_SHIPPING);

export interface ShippingDemoResult {
    slug: string;
    tenantId: number;
    methods: string[];
}

/** Apply the demo shipping setup to one shop (by slug); `null` when the shop does not exist. */
export async function applyDemoShipping(slug: string): Promise<ShippingDemoResult | null> {
    const plan = DEMO_SHIPPING[slug];
    if (!plan) throw new Error(`No demo shipping preset for "${slug}" (have: ${DEMO_SHIPPING_SLUGS.join(", ")})`);
    return db.connection("postgres_admin").transaction(async (trx) => {
        const tenant = await trx.from("tenants").where("slug", slug).first();
        if (!tenant) return null;
        const tenantId = Number(tenant.id);
        const now = DateTime.utc().toSQL()!;

        const provinces = await ensureZone(trx, tenantId, "سایر استان‌ها", true, [], now);
        const tehran = await ensureZone(trx, tenantId, "تهران و کرج", false, ["IR-24", "IR-31"], now);

        const methodIds: number[] = [];
        for (const [index, method] of plan.entries()) {
            const methodId = await ensureMethod(trx, tenantId, method, now);
            methodIds.push(methodId);
            await ensureInstance(trx, tenantId, tehran, methodId, method, method.tehran, index, now);
            await ensureInstance(trx, tenantId, provinces, methodId, method, method.provinces, index, now);
        }

        /** Anything else the shop had (e.g. the old catch-all) stays stored but is no longer offered. */
        await trx
            .from("shipping_zone_methods")
            .where("tenant_id", tenantId)
            .whereNotIn("method_id", methodIds)
            .update({ enabled: false, updated_at: now });

        for (const [key, value] of [
            ["working_days", [...DEFAULT_WORKING_DAYS].sort((a, b) => a - b)],
            ["holidays", DEMO_HOLIDAYS],
        ] as const) {
            await trx
                .table("settings")
                .insert({
                    tenant_id: tenantId,
                    group_key: "shipping",
                    key,
                    value: JSON.stringify(value),
                    type: "json",
                    created_at: now,
                    updated_at: now,
                })
                .onConflict(["tenant_id", "group_key", "key"])
                .merge(["value", "type", "updated_at"]);
        }
        return { slug, tenantId, methods: plan.map((m) => m.code) };
    });
}

async function ensureZone(
    trx: TransactionClientContract,
    tenantId: number,
    name: string,
    fallback: boolean,
    states: string[],
    now: string,
): Promise<number> {
    let zone = fallback
        ? await trx.from("shipping_zones").where("tenant_id", tenantId).where("is_fallback", true).first()
        : await trx.from("shipping_zones").where("tenant_id", tenantId).where("name", name).first();
    if (!zone) {
        const [row] = await trx
            .table("shipping_zones")
            .insert({ tenant_id: tenantId, name, is_fallback: fallback, created_at: now, updated_at: now })
            .returning(["id"]);
        zone = row;
    } else if (zone.name !== name) {
        await trx.from("shipping_zones").where("id", zone.id).update({ name, updated_at: now });
    }
    const zoneId = Number(zone.id);
    for (const code of states) {
        const exists = await trx
            .from("shipping_zone_locations")
            .where("zone_id", zoneId)
            .where("type", "state")
            .where("code", code)
            .first();
        if (!exists) {
            await trx
                .table("shipping_zone_locations")
                .insert({ tenant_id: tenantId, zone_id: zoneId, type: "state", code, created_at: now, updated_at: now });
        }
    }
    return zoneId;
}

async function ensureMethod(trx: TransactionClientContract, tenantId: number, method: DemoMethod, now: string): Promise<number> {
    let row = await trx.from("shipping_methods").where("tenant_id", tenantId).where("code", method.code).first();
    if (!row && method.code === "post_pishtaz") {
        /** Convert the provisioning catch-all (`flat_rate`) instead of leaving it beside the new methods. */
        const legacy = await trx
            .from("shipping_methods")
            .where("tenant_id", tenantId)
            .where("code", "flat_rate")
            .where("delivery_mode", "carrier")
            .first();
        if (legacy) {
            await trx.from("shipping_methods").where("id", legacy.id).update({ code: "post_pishtaz" });
            row = legacy;
        }
    }
    if (!row && method.mode === "scheduled") {
        /** Electro's existing scheduled method keeps its slot calendar. */
        row = await trx
            .from("shipping_methods")
            .where("tenant_id", tenantId)
            .where("delivery_mode", "scheduled")
            .orderBy("id")
            .first();
        if (row) await trx.from("shipping_methods").where("id", row.id).update({ code: method.code });
    }
    const values = {
        title_default: method.title.fa,
        description_default: method.description?.fa ?? null,
        delivery_mode: method.mode,
        carrier_code: method.carrier,
        carrier_name: null,
        handling_days: method.handlingDays,
        dispatch_cutoff: method.cutoff,
        transit_min_days: method.provinces?.transit[0] ?? method.tehran?.transit[0] ?? null,
        transit_max_days: method.provinces?.transit[1] ?? method.tehran?.transit[1] ?? null,
        updated_at: now,
    };
    let methodId: number;
    if (row) {
        methodId = Number(row.id);
        await trx.from("shipping_methods").where("id", methodId).update(values);
    } else {
        const [created] = await trx
            .table("shipping_methods")
            .insert({ tenant_id: tenantId, code: method.code, created_at: now, ...values })
            .returning(["id"]);
        methodId = Number(created.id);
    }
    for (const locale of ["fa", "en"] as const) {
        await trx
            .table("shipping_method_translations")
            .insert({
                tenant_id: tenantId,
                shipping_method_id: methodId,
                locale,
                title: method.title[locale],
                description: method.description?.[locale] ?? null,
                created_at: now,
                updated_at: now,
            })
            .onConflict(["shipping_method_id", "locale"])
            .merge(["title", "description", "updated_at"]);
    }
    return methodId;
}

async function ensureInstance(
    trx: TransactionClientContract,
    tenantId: number,
    zoneId: number,
    methodId: number,
    method: DemoMethod,
    price: DemoZonePrice | undefined,
    ordering: number,
    now: string,
): Promise<void> {
    const existing = await trx.from("shipping_zone_methods").where("zone_id", zoneId).where("method_id", methodId).first();
    const settings =
        method.freeOver !== undefined
            ? { min_amount: method.freeOver, taxable: false }
            : { cost: price?.cost ?? 0, taxable: false };
    const values = {
        enabled: price !== undefined,
        ordering,
        title_override: null,
        settings: JSON.stringify(settings),
        transit_min_days: price && method.mode === "carrier" ? price.transit[0] : null,
        transit_max_days: price && method.mode === "carrier" ? price.transit[1] : null,
        updated_at: now,
    };
    if (existing) {
        await trx.from("shipping_zone_methods").where("id", existing.id).update(values);
    } else if (price !== undefined) {
        await trx
            .table("shipping_zone_methods")
            .insert({ tenant_id: tenantId, zone_id: zoneId, method_id: methodId, created_at: now, ...values });
    }
}
