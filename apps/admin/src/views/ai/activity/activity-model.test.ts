import { describe, expect, it } from "vitest";

import { changeSummary, knownEventAction, outcomeTone, requestOutcome, revokeReasonOf } from "./activity-model";

describe("requestOutcome", () => {
    it("splits answers into done, refused and failed", () => {
        expect(requestOutcome(200)).toBe("ok");
        expect(requestOutcome(304)).toBe("ok");
        expect(requestOutcome(409)).toBe("refused");
        expect(requestOutcome(503)).toBe("failed");
        expect(outcomeTone("failed")).toBe("danger");
        expect(outcomeTone("ok")).toBe("neutral");
    });
});

describe("connection events", () => {
    it("names known actions and revoke reasons only", () => {
        expect(knownEventAction("ai.connection_revoked")).toBe("connection_revoked");
        expect(knownEventAction("connection_revoked")).toBeNull();
        expect(knownEventAction("ai.something_new")).toBeNull();
        expect(revokeReasonOf({ detail: { reason: "idle_expired" } })).toBe("idle_expired");
        expect(revokeReasonOf({ detail: { reason: "made_up" } })).toBeNull();
        expect(revokeReasonOf({ detail: {} })).toBeNull();
    });
});

describe("changeSummary", () => {
    it("groups a request's audit rows by action in first-seen order", () => {
        expect(
            changeSummary({
                changes: [
                    { action: "product.update", entity_kind: "product", entity_id: 1 },
                    { action: "variation.update", entity_kind: "variation", entity_id: 4 },
                    { action: "product.update", entity_kind: "product", entity_id: 2 },
                ],
            }),
        ).toEqual([
            { action: "product.update", count: 2 },
            { action: "variation.update", count: 1 },
        ]);
    });
});
