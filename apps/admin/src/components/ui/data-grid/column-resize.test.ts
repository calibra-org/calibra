import { describe, expect, it } from "vitest";

import { columnSizeVar, columnWidthValue, createFrameThrottle, resolveDragWidth } from "./column-resize";

const bounds = { min: 80, max: 640 };

describe("resolveDragWidth", () => {
    it("widens on a drag toward the inline end under LTR", () => {
        expect(resolveDragWidth(150, 100, 140, false, bounds)).toBe(190);
        expect(resolveDragWidth(150, 100, 60, false, bounds)).toBe(110);
    });

    it("mirrors the delta under RTL", () => {
        expect(resolveDragWidth(150, 100, 60, true, bounds)).toBe(190);
        expect(resolveDragWidth(150, 100, 140, true, bounds)).toBe(110);
    });

    it("clamps to the column bounds", () => {
        expect(resolveDragWidth(150, 100, -500, false, bounds)).toBe(80);
        expect(resolveDragWidth(150, 100, 2000, false, bounds)).toBe(640);
    });

    it("rounds sub-pixel pointer positions", () => {
        expect(resolveDragWidth(150, 100, 100.6, false, bounds)).toBe(151);
    });
});

/** A manual frame clock: frames only run when the test says so. */
function manualFrames() {
    let next = 1;
    const queued = new Map<number, () => void>();
    return {
        request: (callback: () => void) => {
            const handle = next++;
            queued.set(handle, callback);
            return handle;
        },
        cancel: (handle: number) => {
            queued.delete(handle);
        },
        tick: () => {
            const callbacks = [...queued.values()];
            queued.clear();
            for (const callback of callbacks) callback();
        },
        get pending() {
            return queued.size;
        },
    };
}

describe("createFrameThrottle", () => {
    it("runs once per frame with the latest value", () => {
        const frames = manualFrames();
        const runs: number[] = [];
        const throttle = createFrameThrottle<number>((value) => runs.push(value), frames.request, frames.cancel);
        throttle.schedule(1);
        throttle.schedule(2);
        throttle.schedule(3);
        expect(runs).toEqual([]);
        expect(frames.pending).toBe(1);
        frames.tick();
        expect(runs).toEqual([3]);
        throttle.schedule(4);
        frames.tick();
        expect(runs).toEqual([3, 4]);
    });

    it("does nothing on a frame with no scheduled value", () => {
        const frames = manualFrames();
        const runs: number[] = [];
        createFrameThrottle<number>((value) => runs.push(value), frames.request, frames.cancel);
        frames.tick();
        expect(runs).toEqual([]);
    });

    it("flush runs the pending value immediately and only once", () => {
        const frames = manualFrames();
        const runs: number[] = [];
        const throttle = createFrameThrottle<number>((value) => runs.push(value), frames.request, frames.cancel);
        throttle.schedule(7);
        throttle.flush();
        expect(runs).toEqual([7]);
        frames.tick();
        expect(runs).toEqual([7]);
        throttle.flush();
        expect(runs).toEqual([7]);
    });

    it("cancel drops the pending value", () => {
        const frames = manualFrames();
        const runs: number[] = [];
        const throttle = createFrameThrottle<number>((value) => runs.push(value), frames.request, frames.cancel);
        throttle.schedule(9);
        throttle.cancel();
        frames.tick();
        expect(runs).toEqual([]);
        throttle.schedule(10);
        frames.tick();
        expect(runs).toEqual([10]);
    });
});

describe("column width vars", () => {
    it("names the per-column custom property and the width that reads it", () => {
        expect(columnSizeVar("sku")).toBe("--col-sku-size");
        expect(columnWidthValue("sku")).toBe("calc(var(--col-sku-size) * 1px)");
    });
});
