import { describe, expect, it } from "vitest";

import {
    clampPan,
    fitSize,
    IDENTITY,
    KEY_PAN,
    MAX_MAX_SCALE,
    MIN_MAX_SCALE,
    maxScaleFor,
    panBy,
    pinchScale,
    stepIndex,
    swipeStep,
    toggleZoom,
    viewerKeyAction,
    wheelScale,
    ZOOM_STEP,
    zoomAt,
    zoomStep,
} from "./zoom-model";

const STAGE = { width: 1000, height: 800 };

describe("fitSize", () => {
    it("contains a large image inside the stage, keeping its ratio", () => {
        expect(fitSize({ width: 4000, height: 2000 }, STAGE)).toEqual({ width: 1000, height: 500 });
        expect(fitSize({ width: 1600, height: 3200 }, STAGE)).toEqual({ width: 400, height: 800 });
    });

    it("never upscales a small image", () => {
        expect(fitSize({ width: 300, height: 200 }, STAGE)).toEqual({ width: 300, height: 200 });
    });

    it("fills the stage while the natural size is unknown or broken", () => {
        expect(fitSize(null, STAGE)).toEqual(STAGE);
        expect(fitSize({ width: 0, height: 10 }, STAGE)).toEqual(STAGE);
    });
});

describe("maxScaleFor", () => {
    it("allows twice the actual-pixel scale, within the floor and the ceiling", () => {
        expect(maxScaleFor({ width: 3000, height: 3000 }, { width: 600, height: 600 })).toBe(10);
        expect(maxScaleFor({ width: 600, height: 600 }, { width: 600, height: 600 })).toBe(MIN_MAX_SCALE);
        expect(maxScaleFor({ width: 20_000, height: 20_000 }, { width: 500, height: 500 })).toBe(MAX_MAX_SCALE);
        expect(maxScaleFor(null, { width: 500, height: 500 })).toBe(MIN_MAX_SCALE);
    });
});

describe("zoomAt", () => {
    const fitted = { width: 800, height: 800 };

    it("keeps the image point under the cursor fixed on screen", () => {
        const point = { x: 200, y: -100 };
        const next = zoomAt(IDENTITY, 2, point, fitted, STAGE, 8);
        expect(next.scale).toBe(2);
        /** The image point under the cursor, before and after: (p - t) / s. */
        expect((point.x - next.x) / next.scale).toBeCloseTo(point.x);
        expect((point.y - next.y) / next.scale).toBeCloseTo(point.y);
    });

    it("clamps the scale to [1, max] and re-centres at 1", () => {
        expect(zoomAt(IDENTITY, 50, { x: 0, y: 0 }, fitted, STAGE, 6).scale).toBe(6);
        expect(zoomAt({ scale: 3, x: 120, y: -40 }, 0.2, { x: 10, y: 10 }, fitted, STAGE, 6)).toEqual(IDENTITY);
    });

    it("never pans past the image's edge", () => {
        const next = zoomAt(IDENTITY, 2, { x: 5000, y: 5000 }, fitted, STAGE, 8);
        /** At 2× the 800px image is 1600×1600: 300px of slack across a 1000px stage, 400px down an 800px one. */
        expect(Math.abs(next.x)).toBeLessThanOrEqual(300);
        expect(Math.abs(next.y)).toBeLessThanOrEqual(400);
    });
});

describe("zoomStep", () => {
    it("zooms in and out by one step about the centre", () => {
        const fitted = { width: 800, height: 600 };
        const zoomedIn = zoomStep(IDENTITY, 1, fitted, STAGE, 8);
        expect(zoomedIn).toEqual({ scale: ZOOM_STEP, x: 0, y: 0 });
        expect(zoomStep(zoomedIn, -1, fitted, STAGE, 8)).toEqual(IDENTITY);
        expect(zoomStep(IDENTITY, -1, fitted, STAGE, 8)).toEqual(IDENTITY);
    });
});

describe("clampPan / panBy", () => {
    const fitted = { width: 800, height: 400 };

    it("centres an axis the zoomed image still fits on", () => {
        /** 2× → 1600×800: wider than the stage (slack 300), exactly as tall (no slack). */
        expect(clampPan({ scale: 2, x: 999, y: 999 }, fitted, STAGE)).toEqual({ scale: 2, x: 300, y: 0 });
        expect(clampPan({ scale: 2, x: -999, y: -5 }, fitted, STAGE)).toEqual({ scale: 2, x: -300, y: 0 });
    });

    it("pans only while zoomed in", () => {
        expect(panBy(IDENTITY, 50, 50, fitted, STAGE)).toBe(IDENTITY);
        expect(panBy({ scale: 3, x: 0, y: 0 }, 50, -20, fitted, STAGE)).toEqual({ scale: 3, x: 50, y: -20 });
    });
});

describe("wheelScale / pinchScale", () => {
    it("zooms in on a wheel up and out on a wheel down, symmetrically", () => {
        const up = wheelScale(1, -100);
        expect(up).toBeGreaterThan(1);
        expect(wheelScale(up, 100)).toBeCloseTo(1);
    });

    it("converts line and page deltas and caps a huge tick", () => {
        expect(wheelScale(1, -3, 1)).toBeCloseTo(wheelScale(1, -48));
        expect(wheelScale(1, -10_000)).toBeCloseTo(wheelScale(1, -200));
        expect(wheelScale(1, -1, 2)).toBeCloseTo(wheelScale(1, -200));
    });

    it("scales a pinch by the ratio of finger distances", () => {
        expect(pinchScale(2, 100, 150)).toBe(3);
        expect(pinchScale(2, 0, 150)).toBe(2);
    });
});

describe("toggleZoom", () => {
    it("zooms into actual pixels (at least 2×) and back to fit", () => {
        const fitted = { width: 500, height: 500 };
        const inAt = toggleZoom(IDENTITY, { x: 0, y: 0 }, { width: 2000, height: 2000 }, fitted, STAGE, 8);
        expect(inAt.scale).toBe(4);
        expect(toggleZoom(inAt, { x: 0, y: 0 }, { width: 2000, height: 2000 }, fitted, STAGE, 8)).toEqual(IDENTITY);
        expect(toggleZoom(IDENTITY, { x: 0, y: 0 }, { width: 500, height: 500 }, fitted, STAGE, 8).scale).toBe(2);
    });
});

describe("swipeStep", () => {
    it("steps forward on a leftward swipe in LTR and a rightward one in RTL", () => {
        expect(swipeStep(-80, 5, false)).toBe(1);
        expect(swipeStep(80, 5, false)).toBe(-1);
        expect(swipeStep(80, 5, true)).toBe(1);
        expect(swipeStep(-80, 5, true)).toBe(-1);
    });

    it("ignores short and mostly-vertical gestures", () => {
        expect(swipeStep(30, 0, false)).toBeNull();
        expect(swipeStep(80, 70, false)).toBeNull();
    });
});

describe("viewerKeyAction", () => {
    it("steps with the arrows in the reading direction at fit", () => {
        expect(viewerKeyAction("ArrowLeft", { rtl: true, zoomed: false })).toEqual({ type: "step", delta: 1 });
        expect(viewerKeyAction("ArrowRight", { rtl: true, zoomed: false })).toEqual({ type: "step", delta: -1 });
        expect(viewerKeyAction("ArrowLeft", { rtl: false, zoomed: false })).toEqual({ type: "step", delta: -1 });
        expect(viewerKeyAction("ArrowRight", { rtl: false, zoomed: false })).toEqual({ type: "step", delta: 1 });
        expect(viewerKeyAction("ArrowUp", { rtl: false, zoomed: false })).toBeNull();
    });

    it("pans with the arrows while zoomed, the image moving with the key", () => {
        expect(viewerKeyAction("ArrowLeft", { rtl: true, zoomed: true })).toEqual({ type: "pan", dx: KEY_PAN, dy: 0 });
        expect(viewerKeyAction("ArrowDown", { rtl: true, zoomed: true })).toEqual({ type: "pan", dx: 0, dy: -KEY_PAN });
    });

    it("zooms, resets and jumps to the ends", () => {
        expect(viewerKeyAction("+", { rtl: true, zoomed: false })).toEqual({ type: "zoom", direction: 1 });
        expect(viewerKeyAction("=", { rtl: true, zoomed: false })).toEqual({ type: "zoom", direction: 1 });
        expect(viewerKeyAction("-", { rtl: true, zoomed: true })).toEqual({ type: "zoom", direction: -1 });
        expect(viewerKeyAction("0", { rtl: true, zoomed: true })).toEqual({ type: "reset" });
        expect(viewerKeyAction("Home", { rtl: true, zoomed: false })).toEqual({ type: "first" });
        expect(viewerKeyAction("End", { rtl: true, zoomed: false })).toEqual({ type: "last" });
        expect(viewerKeyAction("a", { rtl: true, zoomed: false })).toBeNull();
    });
});

describe("stepIndex", () => {
    it("clamps at both ends instead of wrapping", () => {
        expect(stepIndex(0, -1, 5)).toBe(0);
        expect(stepIndex(4, 1, 5)).toBe(4);
        expect(stepIndex(2, 1, 5)).toBe(3);
        expect(stepIndex(0, 1, 0)).toBe(0);
    });
});
