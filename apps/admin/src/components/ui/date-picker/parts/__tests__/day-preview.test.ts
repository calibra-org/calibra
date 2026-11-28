import { describe, expect, it, vi } from "vitest";

import {
    createFrameScheduler,
    PREVIEW_END_ATTR,
    PREVIEW_MIDDLE_ATTR,
    PREVIEW_START_ATTR,
    paintPreview,
    previewMarksFor,
} from "../day-preview";

describe("previewMarksFor", () => {
    it("marks nothing until both an anchor and a hovered day exist", () => {
        const none = { start: false, middle: false, end: false };
        expect(previewMarksFor("1405-09-10", null, "1405-09-12")).toEqual(none);
        expect(previewMarksFor("1405-09-10", "1405-09-08", null)).toEqual(none);
    });

    it.each([
        ["1405-09-08", { start: true, middle: false, end: false }],
        ["1405-09-09", { start: false, middle: true, end: false }],
        ["1405-09-11", { start: false, middle: true, end: false }],
        ["1405-09-12", { start: false, middle: false, end: true }],
        ["1405-09-07", { start: false, middle: false, end: false }],
        ["1405-09-13", { start: false, middle: false, end: false }],
    ])("hovering after the anchor: %s → %o", (day, marks) => {
        expect(previewMarksFor(day, "1405-09-08", "1405-09-12")).toEqual(marks);
    });

    it("orders the band chronologically when the hovered day is before the anchor", () => {
        expect(previewMarksFor("1405-09-03", "1405-09-08", "1405-09-03")).toEqual({ start: true, middle: false, end: false });
        expect(previewMarksFor("1405-09-08", "1405-09-08", "1405-09-03")).toEqual({ start: false, middle: false, end: true });
        expect(previewMarksFor("1405-09-05", "1405-09-08", "1405-09-03")).toEqual({ start: false, middle: true, end: false });
    });

    it("caps both sides of a one-day band (hovering the anchor itself)", () => {
        expect(previewMarksFor("1405-09-08", "1405-09-08", "1405-09-08")).toEqual({ start: true, middle: false, end: true });
    });

    it("compares across month and year boundaries", () => {
        expect(previewMarksFor("1405-10-01", "1405-09-29", "1405-10-02")).toEqual({ start: false, middle: true, end: false });
        expect(previewMarksFor("1406-01-01", "1405-12-29", "1406-01-01")).toEqual({ start: false, middle: false, end: true });
    });
});

function grid(days: { day: string; extra?: string }[]): HTMLElement {
    const root = document.createElement("div");
    root.innerHTML = days.map(({ day, extra = "" }) => `<span data-day="${day}" ${extra}></span>`).join("");
    return root;
}

function flags(cell: Element): string {
    return [PREVIEW_START_ATTR, PREVIEW_MIDDLE_ATTR, PREVIEW_END_ATTR].map((a) => (cell.hasAttribute(a) ? "1" : "0")).join("");
}

describe("paintPreview", () => {
    it("writes start / middle / end attributes across the band and clears them outside it", () => {
        const root = grid([
            { day: "1405-09-01" },
            { day: "1405-09-02" },
            { day: "1405-09-03" },
            { day: "1405-09-04" },
            { day: "1405-09-05" },
        ]);
        paintPreview(root, "1405-09-02", "1405-09-04");
        expect([...root.querySelectorAll("[data-day]")].map(flags)).toEqual(["000", "100", "010", "001", "000"]);

        paintPreview(root, "1405-09-02", "1405-09-03");
        expect([...root.querySelectorAll("[data-day]")].map(flags)).toEqual(["000", "100", "001", "000", "000"]);

        paintPreview(root, "1405-09-02", null);
        expect([...root.querySelectorAll("[data-day]")].map(flags)).toEqual(["000", "000", "000", "000", "000"]);
    });

    it("never marks outside, hidden or disabled cells", () => {
        const root = grid([
            { day: "1405-09-01", extra: "data-outside" },
            { day: "1405-09-02", extra: "data-hidden" },
            { day: "1405-09-03", extra: "data-disabled" },
            { day: "1405-09-04" },
        ]);
        paintPreview(root, "1405-09-01", "1405-09-04");
        expect([...root.querySelectorAll("[data-day]")].map(flags)).toEqual(["000", "000", "000", "001"]);
    });

    it("leaves unchanged attributes alone, so repainting the same band produces no DOM mutations", () => {
        const root = grid([{ day: "1405-09-01" }, { day: "1405-09-02" }, { day: "1405-09-03" }]);
        paintPreview(root, "1405-09-01", "1405-09-03");
        const observer = new MutationObserver(() => undefined);
        observer.observe(root, { attributes: true, subtree: true });
        paintPreview(root, "1405-09-01", "1405-09-03");
        expect(observer.takeRecords()).toHaveLength(0);
        observer.disconnect();
    });
});

describe("createFrameScheduler", () => {
    function fakeFrames() {
        const callbacks = new Map<number, () => void>();
        let next = 1;
        const request = vi.fn((cb: () => void) => {
            const id = next++;
            callbacks.set(id, cb);
            return id;
        });
        const cancel = vi.fn((id: number) => callbacks.delete(id));
        const flush = () => {
            const pending = [...callbacks.values()];
            callbacks.clear();
            for (const cb of pending) cb();
        };
        return { request, cancel, flush };
    }

    it("collapses a burst of schedules into one frame that runs only the latest task", () => {
        const frames = fakeFrames();
        const scheduler = createFrameScheduler(frames.request, frames.cancel);
        const first = vi.fn();
        const last = vi.fn();
        scheduler.schedule(first);
        scheduler.schedule(last);
        expect(frames.request).toHaveBeenCalledTimes(1);
        frames.flush();
        expect(first).not.toHaveBeenCalled();
        expect(last).toHaveBeenCalledTimes(1);
    });

    it("requests a new frame for work scheduled after the previous frame ran", () => {
        const frames = fakeFrames();
        const scheduler = createFrameScheduler(frames.request, frames.cancel);
        const task = vi.fn();
        scheduler.schedule(task);
        frames.flush();
        scheduler.schedule(task);
        frames.flush();
        expect(frames.request).toHaveBeenCalledTimes(2);
        expect(task).toHaveBeenCalledTimes(2);
    });

    it("cancel drops the pending frame and its task", () => {
        const frames = fakeFrames();
        const scheduler = createFrameScheduler(frames.request, frames.cancel);
        const task = vi.fn();
        scheduler.schedule(task);
        scheduler.cancel();
        frames.flush();
        expect(frames.cancel).toHaveBeenCalledTimes(1);
        expect(task).not.toHaveBeenCalled();
    });
});
