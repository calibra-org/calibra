import { describe, expect, it } from "vitest";

import { BatchItemSkippedError, splitBatchOutcome } from "./batch-outcome";

describe("splitBatchOutcome", () => {
    it("treats every applied id as succeeded", () => {
        expect(splitBatchOutcome([1, 2], [1, 2])).toEqual({ succeeded: [1, 2], failed: [] });
    });

    it("fails the ids the endpoint skipped, keeping request order", () => {
        const result = splitBatchOutcome([1, 2, 3], [3, 1]);
        expect(result.succeeded).toEqual([1, 3]);
        expect(result.failed.map((f) => f.item)).toEqual([2]);
        expect(result.failed[0]?.error).toBeInstanceOf(BatchItemSkippedError);
    });

    it("accepts string ids from the wire", () => {
        expect(splitBatchOutcome([7], ["7"]).succeeded).toEqual([7]);
    });

    it("fails everything when the applied list is missing", () => {
        expect(splitBatchOutcome([4, 5], undefined).failed.map((f) => f.item)).toEqual([4, 5]);
    });
});
