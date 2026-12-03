import { describe, expect, it } from "vitest";

import { returnActionsFor, returnNextStep, returnRefundTotal, returnStatusTone } from "./returns";

describe("returnActionsFor", () => {
    it.each([
        ["requested", ["approve", "reject"]],
        ["approved", ["receive"]],
        ["received", ["refund"]],
        ["refunded", []],
        ["rejected", []],
        ["cancelled", []],
        ["unknown", []],
    ])("%s → %j", (status, expected) => {
        expect(returnActionsFor(status)).toEqual(expected);
    });
});

describe("returnStatusTone", () => {
    it("maps terminal outcomes and falls back to neutral", () => {
        expect(returnStatusTone("refunded")).toBe("success");
        expect(returnStatusTone("rejected")).toBe("danger");
        expect(returnStatusTone("requested")).toBe("warning");
        expect(returnStatusTone("bogus")).toBe("neutral");
    });
});

describe("returnRefundTotal", () => {
    it("sums the per-item estimates", () => {
        expect(returnRefundTotal([{ refund_estimate: 1_000_000 }, { refund_estimate: 250_000 }])).toBe(1_250_000);
        expect(returnRefundTotal([])).toBe(0);
    });
});

describe("returnNextStep", () => {
    it.each([
        ["requested", "approve", "reject"],
        ["approved", "receive", null],
        ["received", "refund", null],
        ["refunded", null, null],
        ["rejected", null, null],
        ["cancelled", null, null],
    ] as const)("%s → primary %s, outline %s", (status, primary, secondary) => {
        const step = returnNextStep(status);
        expect(step.primary).toBe(primary);
        expect(step.secondary).toBe(secondary);
        expect(step.key).toBe(status);
    });

    it("offers exactly the forward actions the API accepts", () => {
        for (const status of ["requested", "approved", "received", "refunded", "rejected", "cancelled"]) {
            const step = returnNextStep(status);
            const offered = [step.primary, step.secondary].filter((action) => action !== null);
            expect(new Set(offered)).toEqual(new Set(returnActionsFor(status)));
        }
    });
});
