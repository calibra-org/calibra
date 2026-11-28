import { describe, expect, it } from "vitest";

import { runBatched } from "./run-batched";

describe("runBatched", () => {
    it("collects failures without aborting the sweep", async () => {
        const result = await runBatched([1, 2, 3, 4], async (n) => {
            if (n % 2 === 0) throw new Error(`boom ${n}`);
        });
        expect(result.succeeded.toSorted()).toEqual([1, 3]);
        expect(result.failed.map((f) => f.item).toSorted()).toEqual([2, 4]);
    });

    it("never exceeds the concurrency cap", async () => {
        let inFlight = 0;
        let peak = 0;
        await runBatched(
            Array.from({ length: 10 }, (_, i) => i),
            async () => {
                inFlight++;
                peak = Math.max(peak, inFlight);
                await new Promise((resolve) => setTimeout(resolve, 2));
                inFlight--;
            },
            { concurrency: 3 },
        );
        expect(peak).toBe(3);
    });

    it("reports progress for every item, ending at the total", async () => {
        const seen: [number, number][] = [];
        await runBatched([1, 2, 3], async () => undefined, { onProgress: (done, total) => seen.push([done, total]) });
        expect(seen).toEqual([
            [1, 3],
            [2, 3],
            [3, 3],
        ]);
    });

    it("resolves immediately for an empty input", async () => {
        const result = await runBatched([], async () => undefined);
        expect(result).toEqual({ succeeded: [], failed: [] });
    });
});
