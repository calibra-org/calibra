/** The kinds of shop the signup asks about; each has a sample pack in `resources/samples/packs.json`. */
export const SHOP_KINDS = ["fashion", "digital", "beauty", "home", "food", "jewellery", "handicraft", "other"] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

/** The pack of a shop that skipped the question. */
export const DEFAULT_SHOP_KIND: ShopKind = "other";

/**
 * The colour a new shop of each kind opens in: its sample shop's own, which the sign-up's preview shows
 * (`apps/marketing/src/content/signup-shops.json`; a test there compares the two). The merchant changes it
 * in the designer like any other.
 */
export const KIND_ACCENTS: Record<ShopKind, string> = {
    fashion: "oklch(42% 0.14 15)",
    digital: "oklch(60% 0.14 175)",
    beauty: "oklch(56% 0.17 0)",
    home: "oklch(48% 0.1 135)",
    food: "oklch(60% 0.15 50)",
    jewellery: "oklch(42% 0.09 165)",
    handicraft: "oklch(46% 0.13 255)",
    other: "oklch(52% 0.19 295)",
};

/** The starting brand of a new shop that sells `kind`. */
export function kindBranding(kind: ShopKind | null | undefined): { palette: { accent: string } } {
    return { palette: { accent: KIND_ACCENTS[kind ?? DEFAULT_SHOP_KIND] } };
}

export function isShopKind(value: unknown): value is ShopKind {
    return typeof value === "string" && (SHOP_KINDS as readonly string[]).includes(value);
}

/** What a `sample_records` row marks. */
export type SampleRecordKind =
    | "product"
    | "category"
    | "customer"
    | "order"
    | "media"
    | "brand"
    | "tag"
    | "attribute"
    | "collection";

/** `orders.created_via` of a sample order. */
export const SAMPLE_ORDER_SOURCE = "sample";

/** Whether an order is one of the seeded, read-only ones. */
export function isSampleOrder(order: { createdVia: string | null }): boolean {
    return order.createdVia === SAMPLE_ORDER_SOURCE;
}

/** SQL for cross-shop reads: leaves sample orders out of a query on `alias`. */
export function notSampleOrderSql(alias = "orders"): string {
    return `${alias}.created_via <> '${SAMPLE_ORDER_SOURCE}'`;
}

/** SQL for cross-shop reads: leaves rows still marked as samples out of a query on `alias`. */
export function notSampleRecordSql(kind: SampleRecordKind, alias: string): string {
    return `NOT EXISTS (SELECT 1 FROM sample_records sr WHERE sr.tenant_id = ${alias}.tenant_id AND sr.entity_kind = '${kind}' AND sr.entity_id = ${alias}.id)`;
}
