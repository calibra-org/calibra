import { describe, expect, it } from "vitest";

import { SCRIPT_MAX_MS } from "#/lib/in-view-script";

import { COMPOSER_BEATS, COMPOSER_FLIP_STEP } from "./beats";

describe("Composer script", () => {
    it("plays in order and settles its last beat inside five seconds", () => {
        const times = COMPOSER_BEATS.map((beat) => beat.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(Math.max(...times) + 415).toBeLessThanOrEqual(4500);
        expect(Math.max(...times)).toBeLessThan(SCRIPT_MAX_MS);
    });

    it("reorders on a beat it plays, after the row is lifted and before it is dropped", () => {
        const steps = COMPOSER_BEATS.map((beat) => beat.step);
        expect(steps.indexOf("lift")).toBeLessThan(steps.indexOf(COMPOSER_FLIP_STEP));
        expect(steps.indexOf(COMPOSER_FLIP_STEP)).toBeLessThan(steps.indexOf("drop"));
    });

    it("ends on the page being published", () => {
        expect(COMPOSER_BEATS.at(-1)?.step).toBe("published");
    });
});
