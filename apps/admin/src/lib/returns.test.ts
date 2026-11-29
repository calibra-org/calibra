import { describe, expect, it } from "vitest";

import { returnActionsFor, returnRefundTotal, returnStatusTone } from "./returns";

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
