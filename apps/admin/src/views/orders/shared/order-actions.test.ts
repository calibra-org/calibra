import { describe, expect, it } from "vitest";

import { headerPaymentPill, type OrderActionFacts, orderActions, orderNextStep } from "./order-actions";

const SHIPPED = { shippedAt: "2026-11-30T10:00:00Z" };

function order(overrides: Partial<OrderActionFacts> = {}): OrderActionFacts {
    return {
        status: "pending",
        paymentStatus: "awaiting_payment",
        paymentMethodCode: "zarinpal",
        grandTotal: 45_400_000,
        refundedTotal: 0,
        isLocked: false,
        shippingInfo: null,
        ...overrides,
    };
}

/** One case per row of `docs/detail-pages.md` §3.1. */
describe("orderActions", () => {
    it("draft: submit is the primary, cancel the draft in the overflow, items editable, never mark-paid", () => {
        const plan = orderActions(order({ status: "draft", paymentMethodCode: "cod", paymentStatus: "awaiting_payment" }));
        expect(plan).toMatchObject({ stage: "draft", primary: "submitDraft", secondary: null, overflow: ["cancelDraft"] });
        expect(plan.canEditItems).toBe(true);
        expect([plan.primary, plan.secondary, ...plan.overflow]).not.toContain("markPaid");
        expect([plan.primary, plan.secondary, ...plan.overflow]).not.toContain("confirmTransfer");
    });

    it("pending online: no primary; hold, cancel and fail in the overflow", () => {
        const plan = orderActions(order());
        expect(plan).toMatchObject({ stage: "awaitingOnline", primary: null, secondary: null });
        expect(plan.overflow).toEqual(["hold", "cancel", "markFailed"]);
        expect(plan.canEditItems).toBe(true);
        expect(plan.canRefund).toBe(false);
    });

    it("on-hold online: cannot be held again", () => {
        const plan = orderActions(order({ status: "on_hold" }));
        expect(plan.stage).toBe("awaitingOnline");
        expect(plan.overflow).toEqual(["cancel", "markFailed"]);
    });

    it("COD not shipped: ship is the primary, confirm the cash is the callout's secondary", () => {
        for (const status of ["pending", "on_hold"] as const) {
            const plan = orderActions(order({ status, paymentMethodCode: "cod", paymentStatus: "awaiting_collection" }));
            expect(plan).toMatchObject({ stage: "codToShip", primary: "ship", secondary: "markPaid" });
            expect(plan.overflow).toContain("cancel");
            expect(plan.canEditItems).toBe(true);
        }
    });

    it("COD shipped: confirming the cash is the primary, tracking the secondary", () => {
        const plan = orderActions(
            order({ status: "on_hold", paymentMethodCode: "cod", paymentStatus: "awaiting_collection", shippingInfo: SHIPPED }),
        );
        expect(plan).toMatchObject({ stage: "codShipped", primary: "markPaid", secondary: "editTracking" });
        expect(plan.overflow).not.toContain("ship");
    });

    it("bank transfer waiting: confirm the transfer is the primary", () => {
        const plan = orderActions(
            order({ status: "on_hold", paymentMethodCode: "bank_transfer", paymentStatus: "awaiting_transfer" }),
        );
        expect(plan).toMatchObject({ stage: "awaitingTransfer", primary: "confirmTransfer", secondary: null });
        expect(plan.overflow).toEqual(["cancel", "markFailed"]);
        expect(plan.overflow).not.toContain("ship");
    });

    it("processing not shipped: ship; refund and cancel-and-refund, never a pure cancel", () => {
        const plan = orderActions(order({ status: "processing", paymentStatus: "paid" }));
        expect(plan).toMatchObject({ stage: "toShip", primary: "ship", secondary: null });
        expect(plan.overflow).toEqual(["complete", "refund", "cancelAndRefund"]);
        expect(plan.overflow).not.toContain("cancel");
        expect(plan.canEditItems).toBe(false);
        expect(plan.paidEditHint).toBe(true);
        expect(plan.refundable).toBe(45_400_000);
    });

    it("completed: no primary; refund only while something is left to refund", () => {
        const plan = orderActions(order({ status: "completed", paymentStatus: "paid", shippingInfo: SHIPPED }));
        expect(plan).toMatchObject({ stage: "completed", primary: null, overflow: ["refund"] });
        const partly = orderActions(
            order({ status: "completed", paymentStatus: "partially_refunded", refundedTotal: 10_000_000, shippingInfo: SHIPPED }),
        );
        expect(partly.refundable).toBe(35_400_000);
        expect(partly.overflow).toEqual(["refund"]);
    });

    it("failed: reopen as the secondary, nothing else", () => {
        const plan = orderActions(order({ status: "failed", paymentStatus: "failed" }));
        expect(plan).toMatchObject({ stage: "failed", primary: null, secondary: "reopen", overflow: [] });
        expect(plan.canRefund).toBe(false);
    });

    it("cancelled and refunded are read-only", () => {
        for (const status of ["cancelled", "refunded"] as const) {
            const plan = orderActions(order({ status, paymentStatus: status === "refunded" ? "refunded" : "cancelled" }));
            expect(plan).toMatchObject({ primary: null, secondary: null, overflow: [], canEditItems: false, canRefund: false });
        }
    });

    it("never offers a refund on unpaid cash on delivery", () => {
        const plan = orderActions(order({ status: "on_hold", paymentMethodCode: "cod", paymentStatus: "awaiting_collection" }));
        expect(plan.canRefund).toBe(false);
        expect(plan.overflow).not.toContain("refund");
    });

    it("never offers a pure cancel on a paid order", () => {
        for (const status of ["processing", "completed"] as const) {
            const plan = orderActions(order({ status, paymentStatus: "paid" }));
            expect([plan.primary, plan.secondary, ...plan.overflow]).not.toContain("cancel");
        }
    });

    it("a locked order's items never become editable", () => {
        expect(orderActions(order({ status: "pending", isLocked: true })).canEditItems).toBe(false);
    });

    it("a processing order whose shipment is already recorded completes instead of shipping again", () => {
        const plan = orderActions(order({ status: "processing", paymentStatus: "paid", shippingInfo: SHIPPED }));
        expect(plan).toMatchObject({ stage: "shippedUnconfirmed", primary: "complete", secondary: "editTracking" });
    });
});

describe("orderNextStep", () => {
    it("names what is due for unpaid offline orders", () => {
        expect(
            orderNextStep(order({ status: "on_hold", paymentMethodCode: "cod", paymentStatus: "awaiting_collection" })),
        ).toEqual({
            tone: "info",
            key: "codToShip",
            amount: 45_400_000,
        });
        expect(
            orderNextStep(
                order({
                    status: "on_hold",
                    paymentMethodCode: "cod",
                    paymentStatus: "awaiting_collection",
                    shippingInfo: SHIPPED,
                }),
            ),
        ).toMatchObject({ tone: "warning", key: "codShipped" });
        expect(
            orderNextStep(order({ status: "pending", paymentMethodCode: "bank_transfer", paymentStatus: "awaiting_transfer" }))
                .key,
        ).toBe("awaitingTransfer");
    });

    it("gives every state a sentence", () => {
        expect(orderNextStep(order({ status: "draft" })).key).toBe("draft");
        expect(orderNextStep(order()).key).toBe("awaitingOnline");
        expect(orderNextStep(order({ status: "on_hold" })).key).toBe("onHoldOnline");
        expect(orderNextStep(order({ status: "processing", paymentStatus: "paid" })).key).toBe("toShip");
        expect(orderNextStep(order({ status: "completed", paymentStatus: "paid" })).key).toBe("completed");
        expect(orderNextStep(order({ status: "completed", paymentStatus: "paid", shippingInfo: SHIPPED })).key).toBe(
            "completedShipped",
        );
        expect(orderNextStep(order({ status: "failed" })).tone).toBe("danger");
        expect(orderNextStep(order({ status: "cancelled" })).key).toBe("cancelled");
        expect(orderNextStep(order({ status: "refunded", refundedTotal: 45_400_000 }))).toEqual({
            tone: "neutral",
            key: "refunded",
            amount: 45_400_000,
        });
    });
});

describe("headerPaymentPill", () => {
    it("shows only what the status does not already say", () => {
        expect(headerPaymentPill({ status: "on_hold", paymentStatus: "awaiting_collection" })).toBe("awaiting_collection");
        expect(headerPaymentPill({ status: "pending", paymentStatus: "awaiting_transfer" })).toBe("awaiting_transfer");
        expect(headerPaymentPill({ status: "completed", paymentStatus: "partially_refunded" })).toBe("partially_refunded");
        expect(headerPaymentPill({ status: "processing", paymentStatus: "paid" })).toBeNull();
        expect(headerPaymentPill({ status: "refunded", paymentStatus: "refunded" })).toBeNull();
        expect(headerPaymentPill({ status: "pending", paymentStatus: "awaiting_payment" })).toBeNull();
        expect(headerPaymentPill({ status: "failed", paymentStatus: "failed" })).toBeNull();
        expect(headerPaymentPill({ status: "draft", paymentStatus: "awaiting_collection" })).toBeNull();
    });
});

/** The API answers 409 `E_SAMPLE_ORDER` to every write on one. */
describe("a sample order", () => {
    it("is read only: no item edits, no refund, no hint that points at one", () => {
        const pending = { status: "pending", paymentMethodCode: "cod", paymentStatus: "awaiting_collection" } as const;
        expect(orderActions(order({ ...pending, isSample: true }))).toMatchObject({ readOnly: true, canEditItems: false });
        const paid = orderActions(order({ status: "completed", paymentStatus: "paid", isSample: true }));
        expect(paid).toMatchObject({ readOnly: true, canRefund: false, paidEditHint: false });
        expect(orderActions(order(pending))).toMatchObject({ readOnly: false, canEditItems: true });
    });
});
