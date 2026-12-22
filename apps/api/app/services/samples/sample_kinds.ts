/** The kinds of shop the signup asks about; each has a sample pack in `resources/samples/packs.json`. */
export const SHOP_KINDS = ["fashion", "digital", "beauty", "home", "food", "jewellery", "handicraft", "other"] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

/** The pack of a shop that skipped the question. */
export const DEFAULT_SHOP_KIND: ShopKind = "other";

export function isShopKind(value: unknown): value is ShopKind {
    return typeof value === "string" && (SHOP_KINDS as readonly string[]).includes(value);
}

/** What a `sample_records` row marks. */
export type SampleRecordKind = "product" | "category" | "customer" | "order" | "media";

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
