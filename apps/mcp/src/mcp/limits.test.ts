import { describe, expect, it } from "vitest";

import { createGrantLimits } from "./limits";

describe("per-grant limits", () => {
    it("refuses calls past the per-minute window and frees them as it slides", () => {
        let now = 0;
        const limits = createGrantLimits({ callsPerMinute: 2, concurrency: 10, now: () => now });
        limits.acquire(1)!();
        limits.acquire(1)!();
        expect(limits.acquire(1)).toBeNull();
        expect(limits.acquire(2)).not.toBeNull();
        now = 60_001;
        expect(limits.acquire(1)).not.toBeNull();
    });

    it("caps concurrent calls per grant until one is released", () => {
        const limits = createGrantLimits({ callsPerMinute: 100, concurrency: 2, now: () => 0 });
        const first = limits.acquire(1)!;
        limits.acquire(1);
        expect(limits.acquire(1)).toBeNull();
        first();
        first();
        expect(limits.acquire(1)).not.toBeNull();
        expect(limits.acquire(1)).toBeNull();
    });
});
