import { describe, expect, it } from "vitest";

import { adminStatusTargets, legalNextStatuses } from "./status-machine";

describe("adminStatusTargets", () => {
    it("never offers processing to an unpaid order (mark-paid owns it)", () => {
        expect(adminStatusTargets("on_hold", "awaiting_collection")).toEqual(["cancelled", "failed"]);
        expect(adminStatusTargets("pending", "awaiting_payment")).toEqual(["on_hold", "failed", "cancelled"]);
    });

    it("never offers refunded (a refund owns it) nor a pure cancel on a paid order", () => {
        expect(adminStatusTargets("processing", "paid")).toEqual(["completed"]);
        expect(adminStatusTargets("completed", "paid")).toEqual([]);
    });

    it("keeps the state machine's other edges", () => {
        expect(adminStatusTargets("draft", "awaiting_payment")).toEqual(legalNextStatuses("draft"));
        expect(adminStatusTargets("failed", "failed")).toEqual(["pending"]);
    });
});
