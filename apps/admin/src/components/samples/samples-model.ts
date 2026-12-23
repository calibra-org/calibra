import type { Samples, SamplesRemoval } from "#/lib/queries/samples";

/** The lists that carry a sample notice, and the count each one looks at. */
export type SampleKind = "products" | "orders" | "customers";

type Counts = Pick<Samples, "products" | "orders" | "customers" | "categories">;

/** The dialog's order: what the shop sells first, then what came of it. */
const PART_ORDER = ["products", "categories", "orders", "customers"] as const;
export type SamplePart = (typeof PART_ORDER)[number];

/** Whether the shop still has anything marked as a sample. */
export function hasSamples(counts: Counts | undefined): boolean {
    return counts !== undefined && PART_ORDER.some((part) => counts[part] > 0);
}

/** The non-empty parts, in the order the dialog names them. */
export function sampleParts(counts: Counts): { part: SamplePart; count: number }[] {
    return PART_ORDER.map((part) => ({ part, count: counts[part] })).filter(({ count }) => count > 0);
}

/**
 * Whether a list says "these are samples". A member who cannot read the counts (staff) learns it from
 * the rows on screen, and a list whose rows arrive first does not wait for the counts either.
 */
export function showsSampleNotice(
    counts: Counts | undefined,
    kind: SampleKind,
    rows: readonly { isSample?: boolean }[],
): boolean {
    return (counts?.[kind] ?? 0) > 0 || rows.some((row) => row.isSample === true);
}

/** What the removal kept because a real order, invoice or product needs it; 0 when everything went. */
export function keptCount(removal: Pick<SamplesRemoval, "kept">): number {
    return removal.kept.products + removal.kept.categories;
}

/** «۸ محصول، ۷ سفارش و ۴ مشتری»: the locale's list, without the comma ICU puts before the Persian «و». */
export function joinParts(parts: readonly string[], locale: string): string {
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(parts).replace(/،\u200f?(?= و )/g, "");
}
