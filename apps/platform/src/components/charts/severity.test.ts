import { describe, expect, it } from "vitest";

import type { InfraThreshold } from "#/lib/types";

import { breachStarts, domainTop, gradientStops, levelOf, niceCeil, scaleBand, worstOf } from "./severity";

const CPU: InfraThreshold = { key: "host.cpu_ratio", direction: "above", warning: 0.85, critical: 0.95 };
const HEALTH: InfraThreshold = { key: "health.score", direction: "below", warning: 75, critical: 50 };

describe("levelOf", () => {
    it.each([
        [0.5, "ok"],
        [0.85, "warning"],
        [0.94, "warning"],
        [0.95, "critical"],
        [null, "unknown"],
        [Number.NaN, "unknown"],
    ] as const)("above: %s → %s", (value, level) => {
        expect(levelOf(value, CPU)).toBe(level);
    });

    it.each([
        [90, "ok"],
        [75, "ok"],
        [74, "warning"],
        [50, "warning"],
        [49, "critical"],
    ] as const)("below (lower is worse): %s → %s", (value, level) => {
        expect(levelOf(value, HEALTH)).toBe(level);
    });

    it("a series without a band is never flagged", () => {
        expect(levelOf(10, undefined)).toBe("ok");
    });
});

describe("gradientStops", () => {
    /** 0 at the bottom (200px), 1 at the top (0px). */
    const scale = (v: number) => 200 - v * 200;

    it("puts each colour change exactly on its threshold line", () => {
        const stops = gradientStops(CPU, scale, 0, 200);
        expect(stops.map((s) => s.level)).toEqual(["critical", "critical", "warning", "warning", "ok", "ok"]);
        expect(stops[1].offset).toBeCloseTo(0.05);
        expect(stops[3].offset).toBeCloseTo(0.15);
    });

    it("clamps thresholds that sit above the visible range", () => {
        const stops = gradientStops({ ...CPU, warning: 2, critical: 3 }, scale, 0, 200);
        expect(stops.every((s) => s.offset >= 0 && s.offset <= 1)).toBe(true);
        expect(stops[3].offset).toBe(0);
    });

    it("mirrors for lower-is-worse bands", () => {
        const healthScale = (v: number) => 100 - v;
        const stops = gradientStops(HEALTH, healthScale, 0, 100);
        expect(stops.map((s) => s.level)).toEqual(["ok", "ok", "warning", "warning", "critical", "critical"]);
        expect(stops[2].offset).toBeCloseTo(0.25);
        expect(stops[4].offset).toBeCloseTo(0.5);
    });
});

describe("breachStarts", () => {
    it("marks the entry into each worse level once, and again after a gap", () => {
        const values = [0.5, 0.9, 0.9, 0.97, 0.97, 0.9, 0.5, 0.5, 0.9, null, 0.9];
        expect(breachStarts(values, CPU)).toEqual([1, 3, 8, 10]);
    });

    it("a one-sample dip back to ok is the same flapping incident", () => {
        expect(breachStarts([0.9, 0.5, 0.9, 0.5, 0.9], CPU)).toEqual([0]);
    });

    it("a de-escalation (critical → warning) is not a new breach", () => {
        expect(breachStarts([0.97, 0.9], CPU)).toEqual([0]);
    });
});

describe("domainTop", () => {
    const P95: InfraThreshold = { key: "http.p95_ms", direction: "above", warning: 1000, critical: 2500 };

    it("keeps its own scale far from the threshold", () => {
        expect(domainTop(120, P95)).toBe(150);
    });

    it("lifts past the warning line once halfway there", () => {
        expect(domainTop(600, P95)).toBe(1200);
    });

    it("shows the critical line once it's crossed", () => {
        expect(domainTop(3000, P95)).toBe(4000);
        expect(domainTop(2500, P95)).toBe(3000);
    });

    it("a fixed max wins, and an empty series still has a scale", () => {
        expect(domainTop(0.2, CPU, 1)).toBe(1);
        expect(domainTop(0, undefined)).toBe(1);
    });
});

describe("helpers", () => {
    it("niceCeil rounds up to a round step", () => {
        expect(niceCeil(87.7)).toBe(100);
        expect(niceCeil(0.052)).toBeCloseTo(0.06);
        expect(niceCeil(500)).toBe(500);
        expect(niceCeil(0)).toBe(1);
    });

    it("worstOf and scaleBand", () => {
        expect(worstOf([0.1, 0.9, null], CPU)).toBe("warning");
        expect(scaleBand(CPU, (v) => v * 100)).toMatchObject({ warning: 85, critical: 95 });
    });
});
