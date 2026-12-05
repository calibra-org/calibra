import { describe, expect, it } from "vitest";

import { SCRIPT_MAX_MS } from "#/lib/in-view-script";

import { DM_BEATS, DM_OTP } from "./beats";

describe("DM card script", () => {
    it("plays in order and lands its last beat by 4.5 s", () => {
        const times = DM_BEATS.map((beat) => beat.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(Math.max(...times) + 415).toBeLessThanOrEqual(4500);
        expect(Math.max(...times)).toBeLessThan(SCRIPT_MAX_MS);
    });

    it("ends on the order being placed", () => {
        expect(DM_BEATS.at(-1)?.step).toBe("done");
    });

    it("types a six-digit code, as the storefront sends", () => {
        expect(DM_OTP).toMatch(/^\d{6}$/);
    });
});
