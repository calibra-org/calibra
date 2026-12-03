import type { CreateOrderInput } from "#/lib/queries/orders";

/**
 * The pure rules of the new-order page (`docs/detail-pages.md` §4.B): what blocks placing the order,
 * the create body, and the estimate the summary shows. The view owns the state; these are unit-tested.
 */

/** One line the operator added. Variable products need a version before the order can be placed. */
export interface NewOrderLine {
    key: string;
    productId: number;
    /** The chosen version; `null` for a simple product, or a variable one still unpicked. */
    variationId: number | null;
    /** The product has versions (it sells only through one of them). */
    hasVariations: boolean;
    quantity: number;
    label: string;
    sku?: string;
    imageUrl?: string | null;
    /** The current unit price in BASE minor units (sale price when there is one), for the estimate. */
    unitPriceMinor: number | null;
}

export interface NewOrderAddress {
    first_name: string;
    last_name: string;
    phone: string;
    address_line_1: string;
    address_line_2: string;
    city: string;
    postcode: string;
    country: string;
}

export interface NewOrderState {
    customerId: number | null;
    guest: boolean;
    contact: { first_name: string; last_name: string; phone: string; email: string };
    lines: NewOrderLine[];
    shipping: NewOrderAddress;
    billingDiffers: boolean;
    billing: NewOrderAddress;
    paymentGatewayId: number | null;
    shippingMethodCode: string | null;
    shippingTotalMinor: number;
    couponCode: string;
    customerNote: string;
    internalNote: string;
}

export const EMPTY_ADDRESS: NewOrderAddress = {
    first_name: "",
    last_name: "",
    phone: "",
    address_line_1: "",
    address_line_2: "",
    city: "",
    postcode: "",
    country: "IR",
};

/** Why the order cannot be placed yet, as a message key under `Orders.new.blocked`, or `null`. */
export type NewOrderBlocker = "noItems" | "pickVersion" | "noCustomer" | "noAddress" | "noPayment" | null;

/** A recipient name: the address's own, else the customer or guest contact's. */
function recipient(address: NewOrderAddress, state: NewOrderState) {
    return {
        first_name: address.first_name.trim() || state.contact.first_name.trim(),
        last_name: address.last_name.trim() || state.contact.last_name.trim(),
        phone: address.phone.trim() || state.contact.phone.trim(),
    };
}

/**
 * The first reason the order can't be placed, in the order the page reads: items, the customer, the
 * address, the payment method. A draft needs only items and a payment method.
 */
export function newOrderBlocker(state: NewOrderState, mode: "place" | "draft" = "place"): NewOrderBlocker {
    if (state.lines.length === 0) return "noItems";
    if (state.lines.some((line) => line.hasVariations && line.variationId === null)) return "pickVersion";
    if (mode === "place") {
        const hasCustomer = state.guest
            ? state.contact.first_name.trim() !== "" && state.contact.phone.trim() !== ""
            : state.customerId !== null;
        if (!hasCustomer) return "noCustomer";
        const ship = recipient(state.shipping, state);
        if (ship.first_name === "" || state.shipping.address_line_1.trim() === "" || state.shipping.city.trim() === "") {
            return "noAddress";
        }
    }
    if (state.paymentGatewayId === null) return "noPayment";
    return null;
}

function toAddress(address: NewOrderAddress, state: NewOrderState, email: string | null): CreateOrderInput["billing_address"] {
    const who = recipient(address, state);
    return {
        first_name: who.first_name || "—",
        last_name: who.last_name || "—",
        phone: who.phone || null,
        email,
        address_line_1: address.address_line_1.trim() || "—",
        address_line_2: address.address_line_2.trim() || null,
        city: address.city.trim() || "—",
        postcode: address.postcode.trim() || null,
        country: address.country || "IR",
    };
}

/**
 * The `POST orders` body. The billing address is the shipping one unless the operator said it
 * differs; the customer note goes to the customer (the internal note is posted separately after
 * create, so it never leaks to them).
 */
export function newOrderBody(state: NewOrderState): CreateOrderInput {
    const email = state.contact.email.trim() || null;
    const shipping = toAddress(state.shipping, state, null);
    const billing = state.billingDiffers ? toAddress(state.billing, state, email) : { ...shipping, email };
    return {
        customer_id: state.guest ? null : state.customerId,
        billing_address: billing,
        shipping_address: shipping,
        payment_gateway_id: state.paymentGatewayId ?? 0,
        customer_note: state.customerNote.trim() || null,
        lines: state.lines.map((line) => ({
            product_id: line.productId,
            variation_id: line.variationId,
            quantity: Math.max(1, line.quantity),
        })),
    };
}

/** The summary's estimate: items at their current price, the typed shipping cost, before discounts and tax. */
export function newOrderEstimate(state: Pick<NewOrderState, "lines" | "shippingTotalMinor" | "shippingMethodCode">): {
    itemsMinor: number;
    shippingMinor: number;
    totalMinor: number;
    complete: boolean;
} {
    let itemsMinor = 0;
    let complete = true;
    for (const line of state.lines) {
        if (line.unitPriceMinor === null) complete = false;
        else itemsMinor += line.unitPriceMinor * Math.max(1, line.quantity);
    }
    const shippingMinor = state.shippingMethodCode === null ? 0 : Math.max(0, state.shippingTotalMinor);
    return { itemsMinor, shippingMinor, totalMinor: itemsMinor + shippingMinor, complete };
}

/** Keeps the steps the place / draft flow runs after `POST orders`, in order (tested for the sequence). */
export function newOrderFollowUps(
    state: NewOrderState,
    mode: "place" | "draft",
): Array<"shipping" | "coupon" | "recalculate" | "pending" | "note"> {
    const steps: Array<"shipping" | "coupon" | "recalculate" | "pending" | "note"> = [];
    if (state.shippingMethodCode !== null) steps.push("shipping");
    if (state.couponCode.trim() !== "") steps.push("coupon");
    if (steps.length > 0) steps.push("recalculate");
    if (mode === "place") steps.push("pending");
    if (state.internalNote.trim() !== "") steps.push("note");
    return steps;
}
