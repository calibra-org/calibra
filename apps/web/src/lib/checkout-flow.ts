/**
 * Pure decisions of the shared checkout controller (`lib/client/use-checkout.ts`), kept here so they
 * are unit-tested once for both templates: which steps are still open, which one to bring into view,
 * and how to recover from a refused "place order".
 */

/** The parts of checkout that can be incomplete, in the order the page walks them. */
export type CheckoutStep = "address" | "email" | "shipping" | "slot" | "payment";

/** Which steps a validation pass covers: everything before payment, or the whole order. */
export type CheckoutScope = "delivery" | "all";

export const STEP_ORDER: readonly CheckoutStep[] = ["address", "email", "shipping", "slot", "payment"];

/** The state the gap check reads (address and email are judged by their own validators). */
export interface CheckoutGapInput {
    scope: CheckoutScope;
    /** The typed address has a problem (never true while a saved address is used). */
    addressIncomplete: boolean;
    /** A guest typed an email that is not one (an empty email is fine). */
    emailInvalid: boolean;
    needsShipping: boolean;
    hasRate: boolean;
    slotRequired: boolean;
    slotSelected: boolean;
    hasMethod: boolean;
}

/**
 * The steps still open, in page order. A bad address stops the check there (the shopper fixes it
 * first); a missing delivery slot only counts once a rate is chosen; payment only in scope `all`.
 */
export function checkoutGaps(input: CheckoutGapInput): CheckoutStep[] {
    if (input.addressIncomplete) return ["address"];
    const gaps: CheckoutStep[] = [];
    if (input.emailInvalid) gaps.push("email");
    if (input.needsShipping && !input.hasRate) gaps.push("shipping");
    else if (input.needsShipping && input.slotRequired && !input.slotSelected) gaps.push("slot");
    if (input.scope === "all" && !input.hasMethod) gaps.push("payment");
    return STEP_ORDER.filter((step) => gaps.includes(step));
}

/** What the page does after "place order" is refused with `code`. */
export type CheckoutRecovery =
    /** The booked slot is gone or missing: reload the cart, reload the slot calendar, show the slot step. */
    | "reload-slots"
    /** A line changed (price, stock): reload the cart so the summary shows the truth. */
    | "reload-cart"
    /** Nothing to reload: the message is the whole answer. */
    | null;

const SLOT_CODES: ReadonlySet<string> = new Set(["E_DELIVERY_SLOT_UNAVAILABLE", "E_DELIVERY_SLOT_REQUIRED"]);
const CART_RELOAD_CODES: ReadonlySet<string> = new Set(["E_PRICE_CHANGED", "E_INSUFFICIENT_STOCK", "E_OUT_OF_STOCK"]);

export function recoveryFor(code: string | null | undefined): CheckoutRecovery {
    if (!code) return null;
    if (SLOT_CODES.has(code)) return "reload-slots";
    if (CART_RELOAD_CODES.has(code)) return "reload-cart";
    return null;
}

/**
 * Whether a refusal over `products` covers the whole cart: taking them out would leave nothing to
 * order, so the page must not promise that removing them helps.
 */
export function refusesWholeCart(
    products: readonly { id: number }[] | undefined,
    lines: readonly { product_id: number }[],
): boolean {
    if (!products?.length || lines.length === 0) return false;
    const refused = new Set(products.map((product) => product.id));
    return lines.every((line) => refused.has(Number(line.product_id)));
}
