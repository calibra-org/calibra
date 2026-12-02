import { describe, expect, it } from "vitest";

import { ORDER_PAYMENT_STATUSES, type OrderPaymentStatus } from "#/lib/payment-status";

import { orderPaymentPillTone } from "./order-row";

describe("orderPaymentPillTone", () => {
    it.each<[OrderPaymentStatus, string]>([
        ["paid", "success"],
        ["awaiting_payment", "warning"],
        ["awaiting_transfer", "warning"],
        ["failed", "danger"],
        ["awaiting_collection", "neutral"],
        ["refunded", "neutral"],
        ["partially_refunded", "neutral"],
        ["cancelled", "neutral"],
    ])("%s reads %s", (status, tone) => {
        expect(orderPaymentPillTone(status)).toBe(tone);
    });

    it("never paints a still-unpaid order green", () => {
        const green = ORDER_PAYMENT_STATUSES.filter((status) => orderPaymentPillTone(status) === "success");
        expect(green).toEqual(["paid"]);
    });

    it("drops to neutral when a risk flag already carries the row's attention", () => {
        expect(orderPaymentPillTone("failed", { hasRiskFlags: true })).toBe("neutral");
        expect(orderPaymentPillTone("paid", { hasRiskFlags: true })).toBe("neutral");
        expect(orderPaymentPillTone("failed", { hasRiskFlags: false })).toBe("danger");
    });
});
