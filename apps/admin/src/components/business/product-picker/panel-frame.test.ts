import { describe, expect, it } from "vitest";

import { POPOVER_MAX_HEIGHT, popoverHeight } from "./panel-frame";

describe("popoverHeight", () => {
    it("is the full height when the roomier side has space", () => {
        expect(popoverHeight({ top: 100, bottom: 136 }, 900)).toBe(POPOVER_MAX_HEIGHT);
        expect(popoverHeight({ top: 800, bottom: 836 }, 900)).toBe(POPOVER_MAX_HEIGHT);
    });

    it("shrinks to the roomier side, so the search row never leaves the screen", () => {
        expect(popoverHeight({ top: 459, bottom: 495 }, 900)).toBe(459 - 22);
    });

    it("never goes under 20rem", () => {
        expect(popoverHeight({ top: 200, bottom: 236 }, 400)).toBe(320);
    });
});
