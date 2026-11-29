/** The slice of a product variation the picker needs (matches `ProductDetail.variations[]`). */
export interface VariationLike {
    id: number;
    attribute_pins: { attribute_id: number; term_id: number }[];
    stock_status?: string | null;
    status?: string | null;
}

/** The slice of an attribute link the picker needs (matches `ProductDetail.attribute_links[]`). */
export interface AttributeLinkLike {
    attribute_id: number;
    position: number;
    used_for_variation: boolean;
    term_ids: number[];
}

/** Chosen term per attribute id. */
export type Selection = Record<number, number | undefined>;

/** The attributes a shopper picks to resolve a variation, in the shop's order. */
export function variationAxes(links: AttributeLinkLike[]): AttributeLinkLike[] {
    return links.filter((link) => link.used_for_variation && link.term_ids.length > 0).sort((a, b) => a.position - b.position);
}

/**
 * Whether a variation is compatible with a (possibly partial) selection. A variation with no pin
 * for an attribute matches any term of it — the WooCommerce "any value" variation.
 */
function compatible(variation: VariationLike, selection: Selection, ignore?: number): boolean {
    return variation.attribute_pins.every((pin) => {
        if (pin.attribute_id === ignore) return true;
        const chosen = selection[pin.attribute_id];
        return chosen === undefined || chosen === pin.term_id;
    });
}

/** A variation the shopper can actually buy: published (or unknown) and not out of stock. */
export function isPurchasable(variation: VariationLike): boolean {
    if (variation.status && variation.status !== "publish" && variation.status !== "active") return false;
    return variation.stock_status !== "out_of_stock";
}

/** The variation the full selection resolves to, or `null` until every axis is chosen. */
export function findVariation(
    variations: VariationLike[],
    axes: AttributeLinkLike[],
    selection: Selection,
): VariationLike | null {
    if (axes.some((axis) => selection[axis.attribute_id] === undefined)) return null;
    return variations.find((variation) => compatible(variation, selection)) ?? null;
}

/**
 * Terms of one axis that still lead to at least one purchasable variation given the other choices —
 * the picker greys out the rest so the shopper can never land on a dead combination.
 */
export function availableTerms(variations: VariationLike[], axis: AttributeLinkLike, selection: Selection): Set<number> {
    const result = new Set<number>();
    for (const term of axis.term_ids) {
        const probe: Selection = { ...selection, [axis.attribute_id]: term };
        if (variations.some((variation) => isPurchasable(variation) && compatible(variation, probe))) result.add(term);
    }
    return result;
}

/** Pre-select every axis that only has one possible term. */
export function initialSelection(axes: AttributeLinkLike[]): Selection {
    const selection: Selection = {};
    for (const axis of axes) {
        if (axis.term_ids.length === 1) selection[axis.attribute_id] = axis.term_ids[0];
    }
    return selection;
}
