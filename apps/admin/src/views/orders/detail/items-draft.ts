import type { AdminOrder } from "#/lib/types";

/** A product (or one of its versions) added while editing; created on «ذخیرهٔ اقلام». */
export interface AddedLine {
    key: string;
    productId: number;
    variationId: number | null;
    name: string;
    variantLabel: string | null;
    sku: string | null;
    imageUrl: string | null;
    quantity: number;
    /** The unit price shown; sent only when the owner changed it, else the API prices it. */
    price: number;
    priceEdited: boolean;
}

export interface AddedFee {
    key: string;
    title: string;
    amount: number;
}

/** The shipping line to save: a method from the shop's catalog and its cost. */
export interface DraftShipping {
    methodCode: string;
    title: string;
    total: number;
}

/**
 * Everything the items edit mode changes (`docs/detail-pages.md` §3.3 (3)). Nothing is written until
 * the header's «ذخیرهٔ اقلام»; «انصراف» throws the draft away.
 */
export interface ItemsDraft {
    /** Quantity / unit price edits to existing lines, by line id. */
    lines: Record<number, { quantity: number; price: number }>;
    removedLines: number[];
    added: AddedLine[];
    fees: AddedFee[];
    removedFees: number[];
    /** `undefined` leaves shipping as it is, `null` removes it. */
    shipping: DraftShipping | null | undefined;
    coupons: string[];
    removedCoupons: string[];
}

export function emptyItemsDraft(): ItemsDraft {
    return {
        lines: {},
        removedLines: [],
        added: [],
        fees: [],
        removedFees: [],
        shipping: undefined,
        coupons: [],
        removedCoupons: [],
    };
}

type Order = Pick<AdminOrder, "lineItems" | "feeLines" | "shippingLines" | "couponLines" | "grandTotal" | "taxTotal">;

/** The number of changes in the draft (an edited line counts once). */
export function itemsDraftChanges(order: Order, draft: ItemsDraft): number {
    const edited = Object.entries(draft.lines).filter(([id, edit]) => {
        const line = order.lineItems.find((row) => row.id === Number(id));
        return (
            line !== undefined &&
            !draft.removedLines.includes(line.id) &&
            (line.quantity !== edit.quantity || line.unitPrice !== edit.price)
        );
    }).length;
    return (
        edited +
        draft.removedLines.length +
        draft.added.length +
        draft.fees.length +
        draft.removedFees.length +
        (draft.shipping === undefined ? 0 : 1) +
        draft.coupons.length +
        draft.removedCoupons.length
    );
}

export interface ItemsEstimate {
    itemsTotal: number;
    shippingTotal: number;
    feesTotal: number;
    discountTotal: number;
    total: number;
    /** `total` minus the saved grand total. */
    delta: number;
}

/**
 * The footer's «مجموع جدید»: the saved totals with the draft applied, the way the API's recompute
 * sums them (lines + shipping + fees + tax − discount). A new coupon's discount is only known after
 * the save, so it is not in the estimate.
 */
export function itemsEstimate(order: Order, draft: ItemsDraft): ItemsEstimate {
    const kept = order.lineItems.filter((line) => !draft.removedLines.includes(line.id));
    const itemsTotal =
        kept.reduce((sum, line) => {
            const edit = draft.lines[line.id];
            return sum + (edit === undefined ? Number(line.total) : edit.quantity * edit.price);
        }, 0) + draft.added.reduce((sum, line) => sum + line.quantity * line.price, 0);
    const shippingTotal =
        draft.shipping === undefined
            ? order.shippingLines.reduce((sum, line) => sum + Number(line.total), 0)
            : draft.shipping === null
              ? 0
              : draft.shipping.total;
    const feesTotal =
        order.feeLines.filter((fee) => !draft.removedFees.includes(fee.id)).reduce((sum, fee) => sum + Number(fee.total), 0) +
        draft.fees.reduce((sum, fee) => sum + fee.amount, 0);
    const discountTotal = order.couponLines
        .filter((line) => !draft.removedCoupons.some((code) => code.toLowerCase() === line.code.toLowerCase()))
        .reduce((sum, line) => sum + Number(line.discount), 0);
    const total = Math.max(0, itemsTotal + shippingTotal + feesTotal + Number(order.taxTotal) - discountTotal);
    return { itemsTotal, shippingTotal, feesTotal, discountTotal, total, delta: total - Number(order.grandTotal) };
}

/** One write of the save sequence, in the order it runs. */
export type ItemsOperation =
    | { kind: "removeCoupon"; code: string }
    | { kind: "removeLine"; lineId: number }
    | { kind: "updateLine"; lineId: number; quantity: number; price: number | null }
    | { kind: "addLine"; productId: number; variationId: number | null; quantity: number; price: number | null }
    | { kind: "removeFee"; feeId: number }
    | { kind: "addFee"; title: string; amount: number }
    | { kind: "removeShipping"; lineId: number }
    | { kind: "updateShipping"; lineId: number; methodCode: string; title: string; total: number }
    | { kind: "addShipping"; methodCode: string; title: string; total: number }
    | { kind: "applyCoupon"; code: string };

/**
 * The draft as the endpoint calls to make, in a safe order: coupons and lines come off first, lines
 * change, lines and fees are added, shipping is set, and new coupons go on last so their discount
 * is computed on the final lines. Each endpoint recomputes the totals itself.
 */
export function itemsOperations(order: Order, draft: ItemsDraft): ItemsOperation[] {
    const ops: ItemsOperation[] = [];
    for (const code of draft.removedCoupons) ops.push({ kind: "removeCoupon", code });
    for (const lineId of draft.removedLines) ops.push({ kind: "removeLine", lineId });
    for (const [rawId, edit] of Object.entries(draft.lines)) {
        const line = order.lineItems.find((row) => row.id === Number(rawId));
        if (line === undefined || draft.removedLines.includes(line.id)) continue;
        if (line.quantity === edit.quantity && line.unitPrice === edit.price) continue;
        ops.push({
            kind: "updateLine",
            lineId: line.id,
            quantity: edit.quantity,
            price: line.unitPrice === edit.price ? null : edit.price,
        });
    }
    for (const line of draft.added) {
        ops.push({
            kind: "addLine",
            productId: line.productId,
            variationId: line.variationId,
            quantity: line.quantity,
            price: line.priceEdited ? line.price : null,
        });
    }
    for (const feeId of draft.removedFees) ops.push({ kind: "removeFee", feeId });
    for (const fee of draft.fees) ops.push({ kind: "addFee", title: fee.title, amount: fee.amount });
    if (draft.shipping !== undefined) {
        const [first, ...rest] = order.shippingLines;
        if (draft.shipping === null) {
            for (const line of order.shippingLines) ops.push({ kind: "removeShipping", lineId: line.id });
        } else if (first === undefined) {
            ops.push({ kind: "addShipping", ...draft.shipping });
        } else {
            ops.push({ kind: "updateShipping", lineId: first.id, ...draft.shipping });
            for (const line of rest) ops.push({ kind: "removeShipping", lineId: line.id });
        }
    }
    for (const code of draft.coupons) ops.push({ kind: "applyCoupon", code });
    return ops;
}
