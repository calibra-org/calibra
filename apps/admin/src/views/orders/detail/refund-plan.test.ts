import { describe, expect, it } from "vitest";

import type { OrderRefundRow } from "#/lib/queries/orders";
import type { AdminOrderLineItem } from "#/lib/types";

import { fullRefundDraft, refundableLines, refundPlan } from "./refund-plan";

const lines = [
    { id: 1, quantity: 3, unitPrice: 1000, total: 3000 },
    { id: 2, quantity: 1, unitPrice: 500, total: 450 },
] as unknown as AdminOrderLineItem[];

const prior = [
    {
        id: 9,
        refund_number: 1000,
        amount_minor: 1000,
        line_items: [{ id: 1, order_line_item_id: 1, quantity: 1, refund_amount_minor: 1000 }],
    },
] as unknown as OrderRefundRow[];

describe("refund plan", () => {
    it("knows what is left per line and values a unit from the line total", () => {
        expect(refundableLines(lines, prior)).toEqual([
            { id: 1, remaining: 2, unit: 1000 },
            { id: 2, remaining: 1, unit: 450 },
        ]);
    });

    it("sends an explicit amount and the picked lines with their value", () => {
        const plan = refundPlan(
            refundableLines(lines, prior),
            { quantities: { 1: 1 }, extra: 200, restock: true, reason: " broken " },
            2450,
        );
        expect(plan).toMatchObject({ linesTotal: 1000, total: 1200, overCap: false });
        expect(plan.request).toEqual({
            amount_minor: 1200,
            line_items: [{ order_line_item_id: 1, quantity: 1, refund_amount_minor: 1000 }],
            restock_requested: true,
            reason: "broken",
        });
    });

    it("caps at the refundable amount and at each line's remaining quantity", () => {
        const refundable = refundableLines(lines, prior);
        expect(refundPlan(refundable, { quantities: { 1: 5 }, extra: 0, restock: true, reason: "" }, 5000).linesTotal).toBe(2000);
        const over = refundPlan(refundable, { quantities: { 1: 2 }, extra: 500, restock: true, reason: "" }, 2450);
        expect(over.overCap).toBe(true);
        expect(over.request).toBeNull();
    });

    it("an amount-only refund never asks to restock (that would put every line back)", () => {
        const plan = refundPlan(refundableLines(lines, prior), { quantities: {}, extra: 300, restock: true, reason: "" }, 2450);
        expect(plan.request).toEqual({ amount_minor: 300, restock_requested: false, reason: null });
        expect(refundPlan([], { quantities: {}, extra: 0, restock: true, reason: "" }, 10).request).toBeNull();
    });

    it("cancel-and-refund picks every remaining unit and refunds exactly what is left", () => {
        const refundable = refundableLines(lines, prior);
        const draft = fullRefundDraft(refundable, 2300);
        expect(draft.quantities).toEqual({ 1: 2, 2: 1 });
        expect(refundPlan(refundable, draft, 2300).request).toMatchObject({ amount_minor: 2300, restock_requested: true });
    });
});
