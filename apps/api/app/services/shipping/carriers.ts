/**
 * How a shipping method reaches the shopper:
 * - `scheduled` — the shop's own fleet or a courier it dispatches: the shopper books a delivery day
 *   + time window (the method's delivery slots). Suits shops with their own drivers (Digikala-style).
 * - `carrier` — handed to a carrier (Tipax, Iran Post, Chapar, …) that cannot promise a day or a
 *   window: the shopper sees an estimated delivery range instead.
 * - `pickup` — collected at the shop; the shopper sees when the order will be ready.
 */
export const DELIVERY_MODES = ["scheduled", "carrier", "pickup"] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

export function isDeliveryMode(value: unknown): value is DeliveryMode {
    return typeof value === "string" && (DELIVERY_MODES as readonly string[]).includes(value);
}

export interface LocalizedText {
    fa: string;
    en: string;
}

export interface CarrierDefinition {
    /** The carrier's brand name. */
    name: LocalizedText;
    /** The checkout title a new method for this carrier starts with. */
    title: LocalizedText;
    /** `courier` = same-city motorbike couriers (usually booked as `scheduled`); `carrier` = parcel networks. */
    kind: "carrier" | "courier";
    /** Typical transit in business days after dispatch, prefilled on a new method. */
    transit: { min: number; max: number };
}

/**
 * The carriers a method can name. Keys are the stable `carrier_code`; the admin and storefront show
 * each one's official logo through their provider-logo registries (same keys). `other` takes a
 * free-text `carrier_name`.
 */
export const CARRIERS = {
    tipax: {
        name: { fa: "تیپاکس", en: "Tipax" },
        title: { fa: "ارسال با تیپاکس", en: "Tipax" },
        kind: "carrier",
        transit: { min: 1, max: 3 },
    },
    post_pishtaz: {
        name: { fa: "پست پیشتاز", en: "Iran Post — Pishtaz" },
        title: { fa: "پست پیشتاز", en: "Iran Post — Pishtaz (express)" },
        kind: "carrier",
        transit: { min: 2, max: 5 },
    },
    post_sefareshi: {
        name: { fa: "پست سفارشی", en: "Iran Post — Sefareshi" },
        title: { fa: "پست سفارشی", en: "Iran Post — Sefareshi (registered)" },
        kind: "carrier",
        transit: { min: 3, max: 7 },
    },
    chapar: {
        name: { fa: "چاپار", en: "Chapar" },
        title: { fa: "ارسال با چاپار", en: "Chapar" },
        kind: "carrier",
        transit: { min: 1, max: 3 },
    },
    amadast: {
        name: { fa: "آمادست", en: "Amadast" },
        title: { fa: "ارسال با آمادست", en: "Amadast" },
        kind: "carrier",
        transit: { min: 1, max: 3 },
    },
    mahex: {
        name: { fa: "ماهکس", en: "Mahex" },
        title: { fa: "ارسال با ماهکس", en: "Mahex" },
        kind: "carrier",
        transit: { min: 1, max: 3 },
    },
    alopeyk: {
        name: { fa: "الوپیک", en: "Alopeyk" },
        title: { fa: "پیک الوپیک", en: "Alopeyk courier" },
        kind: "courier",
        transit: { min: 0, max: 1 },
    },
    snappbox: {
        name: { fa: "اسنپ‌باکس", en: "Snapp Box" },
        title: { fa: "پیک اسنپ‌باکس", en: "Snapp Box courier" },
        kind: "courier",
        transit: { min: 0, max: 1 },
    },
    miare: {
        name: { fa: "میاره", en: "Miare" },
        title: { fa: "پیک میاره", en: "Miare courier" },
        kind: "courier",
        transit: { min: 0, max: 1 },
    },
} as const satisfies Record<string, CarrierDefinition>;

export type KnownCarrierCode = keyof typeof CARRIERS;
/** Every accepted `carrier_code`: the known carriers plus `other` (named by `carrier_name`). */
export const CARRIER_CODES = [...(Object.keys(CARRIERS) as KnownCarrierCode[]), "other"] as const;
export type CarrierCode = KnownCarrierCode | "other";

export function isKnownCarrier(code: string | null | undefined): code is KnownCarrierCode {
    return typeof code === "string" && Object.hasOwn(CARRIERS, code);
}

function pick(text: LocalizedText, locale: string): string {
    return locale === "en" ? text.en : text.fa;
}

/** The carrier's display name in `locale`: the registry name, or the custom name for `other`; `null` for none. */
export function carrierDisplayName(code: string | null, customName: string | null, locale: string): string | null {
    if (isKnownCarrier(code)) return pick(CARRIERS[code].name, locale);
    if (code === "other") return customName?.trim() || null;
    return null;
}

/**
 * The checkout title a method starts with, never a raw method type: pickup → «تحویل حضوری», a
 * known carrier → its title, the shop's own courier → «پیک فروشگاه», `free_shipping` → «ارسال رایگان»,
 * anything else → «ارسال عادی» (or "ارسال با <name>" for an `other` carrier).
 */
export function defaultMethodTitle(input: {
    code?: string | null;
    mode: DeliveryMode;
    carrierCode: string | null;
    carrierName?: string | null;
}): LocalizedText {
    if (input.mode === "pickup") return { fa: "تحویل حضوری", en: "In-store pickup" };
    if (input.code === "free_shipping") return { fa: "ارسال رایگان", en: "Free shipping" };
    if (isKnownCarrier(input.carrierCode)) return { ...CARRIERS[input.carrierCode].title };
    const custom = input.carrierCode === "other" ? input.carrierName?.trim() : "";
    if (custom) return { fa: `ارسال با ${custom}`, en: custom };
    if (input.mode === "scheduled") return { fa: "پیک فروشگاه", en: "Shop courier" };
    return { fa: "ارسال عادی", en: "Standard delivery" };
}
