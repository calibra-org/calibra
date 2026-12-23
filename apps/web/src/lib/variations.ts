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

/** Terms of one axis that lead to at least one purchasable variation given the choices in `selection`. */
export function availableTerms(variations: VariationLike[], axis: AttributeLinkLike, selection: Selection): Set<number> {
    const result = new Set<number>();
    for (const term of axis.term_ids) {
        const probe: Selection = { ...selection, [axis.attribute_id]: term };
        if (variations.some((variation) => isPurchasable(variation) && compatible(variation, probe))) result.add(term);
    }
    return result;
}

/**
 * The selection after tapping a term. The tapped term always wins: every other choice that can still
 * be bought together with it stays (checked in the shop's axis order), a choice that cannot is
 * dropped, so the shopper picks it again. It is never swapped for another one, because a size that
 * changed by itself is a wrong order.
 */
export function chooseTerm(
    variations: VariationLike[],
    axes: AttributeLinkLike[],
    selection: Selection,
    attributeId: number,
    termId: number | undefined,
): Selection {
    if (termId === undefined) return { ...selection, [attributeId]: undefined };
    let next: Selection = { [attributeId]: termId };
    for (const axis of axes) {
        const chosen = selection[axis.attribute_id];
        if (axis.attribute_id === attributeId || chosen === undefined) continue;
        const probe = { ...next, [axis.attribute_id]: chosen };
        if (variations.some((variation) => isPurchasable(variation) && compatible(variation, probe))) next = probe;
    }
    return next;
}

/** What an axis offers right now ({@link viewAxis}). */
export interface AxisView {
    /** Terms that go with the choices on the axes above this one. */
    allowed: Set<number>;
    /** Terms that can be bought at all; one missing here is sold out in every combination. */
    buyable: Set<number>;
    /** The axes above it that narrow it: chosen, with more than one term to choose from. */
    within: number[];
}

/**
 * An axis is narrowed only by the axes above it, never by the ones below: a colour is always open, and
 * a size is or is not made in that colour. Narrowing both ways leaves shoppers with options that look
 * blocked for a reason they cannot see.
 */
export function viewAxis(
    variations: VariationLike[],
    axes: AttributeLinkLike[],
    axis: AttributeLinkLike,
    selection: Selection,
): AxisView {
    const chosenAbove = axes
        .slice(
            0,
            axes.findIndex((other) => other.attribute_id === axis.attribute_id),
        )
        .filter((other) => selection[other.attribute_id] !== undefined);
    const above = Object.fromEntries(chosenAbove.map((other) => [other.attribute_id, selection[other.attribute_id]]));
    return {
        allowed: availableTerms(variations, axis, above),
        buyable: availableTerms(variations, axis, {}),
        within: chosenAbove.filter((other) => other.term_ids.length > 1).map((other) => other.attribute_id),
    };
}

/**
 * For a term its axis does not offer right now: the nearest axis above it where another choice would,
 * and which terms there do. `null` when no single change is enough.
 */
export function waysToTerm(
    variations: VariationLike[],
    axes: AttributeLinkLike[],
    axis: AttributeLinkLike,
    termId: number,
    selection: Selection,
): { attributeId: number; termIds: number[] } | null {
    const above = axes.slice(
        0,
        axes.findIndex((other) => other.attribute_id === axis.attribute_id),
    );
    const wanted: Selection = { [axis.attribute_id]: termId };
    for (const other of above) wanted[other.attribute_id] = selection[other.attribute_id];
    for (const other of above.reverse()) {
        const found = availableTerms(variations, other, wanted);
        if (found.size > 0) return { attributeId: other.attribute_id, termIds: [...found] };
    }
    return null;
}

/** Pre-select every axis that only has one possible term. */
export function initialSelection(axes: AttributeLinkLike[]): Selection {
    const selection: Selection = {};
    for (const axis of axes) {
        if (axis.term_ids.length === 1) selection[axis.attribute_id] = axis.term_ids[0];
    }
    return selection;
}

/** Stock as the API reports it on a product or a variation. */
export type StockStatus = "in_stock" | "out_of_stock" | "on_backorder" | null | undefined;

/** A variation with the price fields a buy box shows. */
export interface PricedVariation extends VariationLike {
    regular_price?: number | null;
    effective_price?: number | null;
    on_sale: boolean;
}

/** The product-level fields {@link resolvePurchase} falls back to (simple products, or no choice yet). */
export interface PurchaseProductLike {
    type: string;
    regular_price?: number | null;
    effective_price?: number | null;
    on_sale: boolean;
    stock_status?: StockStatus;
}

/** What a buy box shows for the current choice — every number the API's own, nothing computed. */
export interface PurchaseState<V extends PricedVariation> {
    /** The variation the full selection resolves to (`null` for simple products or until every axis is chosen). */
    variation: V | null;
    /** A variable product still waiting for one or more choices. */
    needsChoice: boolean;
    /** Attribute ids not chosen yet, in the shop's axis order. */
    missing: number[];
    /** Stock of the resolved variation, or of the product; `null` while a choice is pending. */
    stock: StockStatus;
    effective: number | null;
    regular: number | null;
    onSale: boolean;
    /** Whether "add to cart" may run. */
    canBuy: boolean;
}

/**
 * Resolve the buy box for a (possibly partial) selection. Prices follow the variation once one is
 * resolved and the product otherwise (the product's price is its "from" price); a full selection
 * that matches no variation is not buyable, and neither is anything out of stock.
 */
export function resolvePurchase<V extends PricedVariation>(
    product: PurchaseProductLike,
    axes: AttributeLinkLike[],
    variations: V[],
    selection: Selection,
): PurchaseState<V> {
    const variable = product.type === "variable" && axes.length > 0;
    const missing = variable ? axes.filter((axis) => selection[axis.attribute_id] === undefined).map((a) => a.attribute_id) : [];
    const variation = variable && missing.length === 0 ? (findVariation(variations, axes, selection) as V | null) : null;
    const needsChoice = variable && missing.length > 0;
    let stock: StockStatus = product.stock_status;
    if (variable && needsChoice) stock = null;
    else if (variable) stock = variation ? (variation.stock_status as StockStatus) : "out_of_stock";
    const canBuy = !needsChoice && stock !== "out_of_stock" && (!variable || (variation !== null && isPurchasable(variation)));
    return {
        variation,
        needsChoice,
        missing,
        stock,
        effective: variation?.effective_price ?? product.effective_price ?? null,
        regular: variation?.regular_price ?? product.regular_price ?? null,
        onSale: variation ? variation.on_sale : product.on_sale,
        canBuy,
    };
}
