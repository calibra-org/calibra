/**
 * Pure helpers for the bazaar product page (tested in `pdp.test.ts`).
 */

/** A specification group (matches `SpecGroup` from the product page model). */
export interface SpecGroupLike<Row> {
    title: string | null;
    rows: Row[];
}

/** Keep the first `limit` rows across groups, in order; groups left empty are dropped. */
export function previewSpecGroups<Row, G extends SpecGroupLike<Row>>(groups: readonly G[], limit: number): G[] {
    const out: G[] = [];
    let left = limit;
    for (const group of groups) {
        if (left <= 0) break;
        const rows = group.rows.slice(0, left);
        left -= rows.length;
        if (rows.length > 0) out.push({ ...group, rows });
    }
    return out;
}

/**
 * How full each of five stars is for an average (0–1 per star): `3.4` → `[1, 1, 1, 0.4, 0]`. Values
 * outside 0–5 are clamped.
 */
export function starFills(average: number): number[] {
    const value = Math.min(5, Math.max(0, Number.isFinite(average) ? average : 0));
    return [0, 1, 2, 3, 4].map((i) => Math.min(1, Math.max(0, value - i)));
}

/** A bar's width in percent of the total (0 when there is nothing to divide), rounded. */
export function sharePercent(part: number, total: number): number {
    if (total <= 0 || part <= 0) return 0;
    return Math.round((Math.min(part, total) / total) * 100);
}

/**
 * Split a "Label: value" key feature into a tile's label and value; without a usable colon the
 * whole text is the value.
 */
export function splitFeature(feature: string): { label: string | null; value: string } {
    const text = feature.trim();
    const at = text.indexOf(":");
    if (at <= 0 || at === text.length - 1) return { label: null, value: text };
    return { label: text.slice(0, at).trim(), value: text.slice(at + 1).trim() };
}

/** The section ids the product page links to (section nav, rating chip → reviews). */
export const PDP_SECTIONS = { intro: "intro", specs: "specs", reviews: "reviews" } as const;
