import { describe, expect, it } from "vitest";

import { SCRIPT_MAX_MS } from "#/lib/in-view-script";
import { activeProvinces } from "#/mocks/map/map-data";

import { FILL_MS, FILL_STAGGER_MS, MAP_BEATS, PULSE_MS } from "./beats";

describe("map script", () => {
    it("plays in order: fill, the order lands, the tooltip pins", () => {
        expect(MAP_BEATS.map((beat) => beat.step)).toEqual(["fill", "order", "tip"]);
        const times = MAP_BEATS.map((beat) => beat.at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
    });

    it("has filled every province before the order lands, and ends inside five seconds", () => {
        const at = (step: string) => MAP_BEATS.find((beat) => beat.step === step)?.at ?? 0;
        expect(at("fill") + (activeProvinces - 1) * FILL_STAGGER_MS + FILL_MS).toBeLessThanOrEqual(at("order"));
        expect(Math.max(at("tip") + 300, at("order") + PULSE_MS)).toBeLessThan(SCRIPT_MAX_MS);
    });
});
