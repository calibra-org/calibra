import { describe, expect, it } from "vitest";

import { AUTOSAVE_BEATS, CRAFT_MAX_MS, DATE_BEATS, RESTOCK_BEATS, SETTLE_MS } from "./beats";

describe("craft band scripts", () => {
    it.each([
        ["autosave", AUTOSAVE_BEATS],
        ["date", DATE_BEATS],
        ["restock", RESTOCK_BEATS],
    ] as const)("%s plays in order and ends within three seconds", (_, beats) => {
        const times = beats.map((beat) => beat.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
        expect(Math.max(...times) + 300).toBeLessThanOrEqual(CRAFT_MAX_MS);
    });

    it("saves once, a full settle window after the last flip", () => {
        const at = (step: string) => AUTOSAVE_BEATS.find((beat) => beat.step === step)?.at ?? 0;
        expect(at("saved") - at("again")).toBe(SETTLE_MS);
        expect(AUTOSAVE_BEATS.filter((beat) => beat.step === "saved")).toHaveLength(1);
    });
});
