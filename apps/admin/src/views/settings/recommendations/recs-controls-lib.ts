import type { RecsExplain, RecsExplainItem, RecsExplainList, RecsMerchantSettings } from "#/lib/queries/recommendations";

/**
 * Pure rules of the recommendation controls (`docs/recommendations-reference.md`): when two exclusion
 * states are the same (settle-then-persist compares them), how the explain view words what a list
 * slot shows, and whether a pair's evidence passed its people gate.
 */

export interface Exclusions {
    products: number[];
    categories: number[];
    brands: number[];
}

export function exclusionsOf(settings: RecsMerchantSettings | undefined): Exclusions {
    return {
        products: settings?.excluded_product_ids ?? [],
        categories: settings?.excluded_category_ids ?? [],
        brands: settings?.excluded_brand_ids ?? [],
    };
}

/** Two id lists hold the same ids (order and duplicates do not matter: the API stores a set). */
export function sameIds(a: readonly number[], b: readonly number[]): boolean {
    const left = new Set(a);
    const right = new Set(b);
    if (left.size !== right.size) return false;
    for (const id of left) if (!right.has(id)) return false;
    return true;
}

export function sameExclusions(a: Exclusions, b: Exclusions): boolean {
    return sameIds(a.products, b.products) && sameIds(a.categories, b.categories) && sameIds(a.brands, b.brands);
}

/** The exclusion lists as the PATCH body. */
export function exclusionsPatch(value: Exclusions) {
    return {
        excluded_product_ids: [...new Set(value.products)],
        excluded_category_ids: [...new Set(value.categories)],
        excluded_brand_ids: [...new Set(value.brands)],
    };
}

/** What a list's slot on the product page shows now. */
export type ShownLine =
    | { kind: "same" }
    | { kind: "fallback" }
    | { kind: "other"; list: RecsExplainList["kind"] }
    | { kind: "hidden" };

export function shownLine(list: Pick<RecsExplainList, "kind" | "shown">): ShownLine {
    if (!list.shown) return { kind: "hidden" };
    if (list.shown.kind !== list.kind) return { kind: "other", list: list.shown.kind };
    return list.shown.source === "fallback" ? { kind: "fallback" } : { kind: "same" };
}

/**
 * Whether the pair passed the people gate of the relation behind its source (co-view: visitors,
 * co-cart: carts, co-buy: buyers); `null` for sources without a behavioural gate (picks, content,
 * the fallback).
 */
export function evidencePasses(item: Pick<RecsExplainItem, "source" | "evidence">, gates: RecsExplain["gates"]): boolean | null {
    if (item.source === "co_view") return item.evidence.co_view >= gates.co_view_people;
    if (item.source === "co_cart") return item.evidence.co_cart >= gates.co_cart_people;
    if (item.source === "co_buy") return item.evidence.co_buy >= gates.co_buy_buyers;
    return null;
}

/** Status tone: shown items are quiet, merchant-caused hides are flagged, the rest are muted. */
export function statusTone(status: RecsExplainItem["status"]): "shown" | "merchant" | "muted" {
    if (status === "shown") return "shown";
    if (status.startsWith("excluded_") || status === "automatic_off") return "merchant";
    return "muted";
}

/** A headline in the editing language, or `""`. */
export function headlineIn(headline: Partial<Record<string, string>> | undefined, locale: string): string {
    return headline?.[locale] ?? "";
}

/**
 * A category's price-band state for the settings list: `off` (the merchant switched the card off),
 * `custom` (their own threshold) or `default` (the category's median, nothing to say).
 */
export function priceBandState(band: { threshold: number | null; enabled: boolean } | undefined): "off" | "custom" | "default" {
    if (!band) return "default";
    if (!band.enabled) return "off";
    return band.threshold === null ? "default" : "custom";
}
