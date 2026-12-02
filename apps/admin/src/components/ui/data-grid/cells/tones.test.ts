import { describe, expect, it } from "vitest";

import { Banknote, Percent, Truck } from "#/icons";

import { deadlineTone, meterTone, rationRowAccents } from "./tones";
import { defineTypeIndicators, MAX_TONED_TYPES } from "./type-indicators";

/** The restraint rules as pure functions: the two-accent ration, meter thresholds, deadline tone, the type-map ration. */

const NOW = new Date(2026, 11, 2, 10, 0);
const at = (days: number, hours = 0) => new Date(2026, 11, 2 + days, 10 + hours, 0).toISOString();

describe("rationRowAccents", () => {
    it("keeps every accent while the row has two or fewer", () => {
        expect(rationRowAccents({ status: true, type: true })).toEqual({
            attention: false,
            status: true,
            rating: false,
            type: true,
        });
    });

    it("drops the type tint first when an attention signal makes a third accent", () => {
        expect(rationRowAccents({ attention: true, status: true, type: true })).toMatchObject({
            attention: true,
            status: true,
            type: false,
        });
    });

    it("ranks rating above the type tint and below the status pill", () => {
        expect(rationRowAccents({ status: true, rating: true, type: true })).toMatchObject({
            status: true,
            rating: true,
            type: false,
        });
        expect(rationRowAccents({ attention: true, status: true, rating: true })).toMatchObject({
            attention: true,
            status: true,
            rating: false,
        });
    });

    it("does not spend a slot on an accent the row does not show", () => {
        expect(rationRowAccents({ attention: true, status: false, type: true })).toMatchObject({
            attention: true,
            type: true,
        });
    });
});

describe("meterTone", () => {
    it.each([
        [0, 50, "neutral"],
        [39, 50, "neutral"],
        [40, 50, "warning"],
        [49, 50, "warning"],
        [50, 50, "danger"],
        [70, 50, "danger"],
        [3, 0, "neutral"],
    ] as const)("%d of %d → %s", (value, max, tone) => {
        expect(meterTone(value, max)).toBe(tone);
    });
});

describe("deadlineTone", () => {
    it("is quiet more than a week out", () => {
        expect(deadlineTone(at(8), NOW)).toBeNull();
    });

    it("warns from seven calendar days out until it passes", () => {
        expect(deadlineTone(at(7), NOW)).toBe("warning");
        expect(deadlineTone(at(0, 3), NOW)).toBe("warning");
    });

    it("is danger once passed, unless the row's status already says so", () => {
        expect(deadlineTone(at(0, -1), NOW)).toBe("danger");
        expect(deadlineTone(at(-3), NOW, { signalledElsewhere: true })).toBeNull();
    });
});

describe("defineTypeIndicators", () => {
    it("freezes a map with at most two toned types", () => {
        const map = defineTypeIndicators({
            percent: { icon: Percent, tone: "info" },
            free_shipping: { icon: Truck, tone: "success" },
            fixed_cart: { icon: Banknote, tone: "neutral" },
        });
        expect(Object.isFrozen(map)).toBe(true);
        expect(map.percent.tone).toBe("info");
    });

    it(`refuses a map that tones more than ${MAX_TONED_TYPES} types`, () => {
        expect(() =>
            defineTypeIndicators({
                a: { icon: Percent, tone: "info" },
                b: { icon: Truck, tone: "success" },
                c: { icon: Banknote, tone: "info" },
            }),
        ).toThrow();
    });
});
