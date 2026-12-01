/**
 * Search-as-you-type text helpers shared by the header search (client) and `/api/suggest` (server).
 * Pure.
 */

/** Lower-case, trim, and fold the Arabic yeh/kaf to Persian so "كتاب" matches "کتاب". */
export function foldText(text: string): string {
    return text.trim().toLocaleLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ");
}

/** A brand the search can suggest (`value` is the `brand=` URL value: slug, else id). */
export interface SearchBrand {
    value: string;
    label: string;
}

/** The brand fields a match needs (a full API `Brand` satisfies it). */
export interface BrandLike {
    id: number;
    slug?: string | null;
    name?: string | null;
}

/**
 * The named brands whose name contains the query (folded), in the shop's order, at most `limit`.
 * Fewer than two characters match nothing.
 */
export function matchBrands(brands: readonly BrandLike[], query: string, limit = 2): SearchBrand[] {
    const needle = foldText(query);
    if (needle.length < 2) return [];
    const out: SearchBrand[] = [];
    for (const brand of brands) {
        const label = (brand.name ?? "").trim();
        if (label === "" || !foldText(label).includes(needle)) continue;
        out.push({ value: brand.slug || String(brand.id), label });
        if (out.length >= limit) break;
    }
    return out;
}
