import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BEATS, createDirector, type Phase, REPLAY_LEAD, S1_AT, SHORT_BEATS } from "./director";

/**
 * The director's clock (PLAN §3.2): it waits for the frame to be visible, lands S1 no earlier than
 * 3200ms after navigation, walks the beat table, freezes on a pause (the visitor's, a hidden tab or
 * the frame scrolled away), and replays from the calm dashboard. jsdom has no IntersectionObserver
 * and no `getAnimations`, so both are stood in for; the timers and `performance.now` are faked.
 */
let observe: (ratio: number) => void;

class FakeObserver {
    constructor(callback: (entries: { intersectionRatio: number }[]) => void) {
        observe = (ratio) => callback([{ intersectionRatio: ratio }]);
    }
    observe() {}
    disconnect() {}
}

function frame() {
    const root = document.createElement("div");
    root.setAttribute("data-hero", "");
    const animations = [{ playState: "running", pause: vi.fn(), play: vi.fn(), cancel: vi.fn() }];
    Object.assign(root, { getAnimations: () => animations });
    return { root, animation: animations[0]! };
}

function start(beats = () => BEATS) {
    const { root, animation } = frame();
    const phases: Phase[] = [];
    const director = createDirector(root, (phase) => phases.push(phase), beats);
    return { root, animation, phases, director };
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.stubGlobal("IntersectionObserver", FakeObserver);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("hero director", () => {
    it("does nothing until a third of the frame is visible", () => {
        const { root } = start();
        observe(0.2);
        vi.advanceTimersByTime(20_000);
        expect(root.dataset.step).toBeUndefined();
    });

    it("lands S1 at 3200ms after navigation when it starts early, then walks every beat to the hold", () => {
        const { root, phases } = start();
        vi.advanceTimersByTime(1000);
        observe(0.5);
        vi.advanceTimersByTime(S1_AT - 1000 - 1);
        expect(root.dataset.step).toBeUndefined();
        vi.advanceTimersByTime(1);
        expect(root.dataset.step).toBe("s1");
        vi.advanceTimersByTime(5000 - S1_AT);
        expect(root.dataset.step).toBe("s3");
        vi.advanceTimersByTime(9600 - 5000);
        expect(root.dataset.step).toBe("end");
        expect(phases.at(-1)).toBe("done");
    });

    it("starts the story at once when the frame first shows up after 3200ms", () => {
        const { root } = start();
        vi.advanceTimersByTime(6000);
        observe(1);
        vi.advanceTimersByTime(0);
        expect(root.dataset.step).toBe("s1");
    });

    it("freezes the clock and the frame's animations on pause, and picks up where it stopped", () => {
        const { root, animation, phases, director } = start();
        observe(1);
        vi.advanceTimersByTime(5000);
        expect(root.dataset.step).toBe("s3");
        director.toggle();
        expect(phases.at(-1)).toBe("paused");
        expect(root.dataset.paused).toBe("");
        expect(animation.pause).toHaveBeenCalled();
        vi.advanceTimersByTime(10_000);
        expect(root.dataset.step).toBe("s3");
        director.toggle();
        expect(phases.at(-1)).toBe("playing");
        expect(root.dataset.paused).toBeUndefined();
        expect(animation.play).toHaveBeenCalled();
        vi.advanceTimersByTime(299);
        expect(root.dataset.step).toBe("s3");
        vi.advanceTimersByTime(1);
        expect(root.dataset.step).toBe("s3b");
    });

    it("pauses while the frame is scrolled away, without showing the visitor a paused control", () => {
        const { root, phases } = start();
        observe(1);
        vi.advanceTimersByTime(4000);
        observe(0.05);
        vi.advanceTimersByTime(10_000);
        expect(root.dataset.step).toBe("s2");
        expect(phases.at(-1)).toBe("playing");
        observe(0.5);
        vi.advanceTimersByTime(400);
        expect(root.dataset.step).toBe("s3");
    });

    it("replays from the calm dashboard, S1 again after the lead", () => {
        const { root, phases, director } = start();
        observe(1);
        vi.advanceTimersByTime(10_000);
        expect(phases.at(-1)).toBe("done");
        director.toggle();
        expect(root.dataset.step).toBeUndefined();
        expect(phases.at(-1)).toBe("playing");
        vi.advanceTimersByTime(REPLAY_LEAD);
        expect(root.dataset.step).toBe("s1");
    });

    it("holds after S3 on the short story", () => {
        const { root, phases } = start(() => SHORT_BEATS);
        observe(1);
        vi.advanceTimersByTime(5600);
        expect(root.dataset.step).toBe("end");
        expect(phases.at(-1)).toBe("done");
    });

    it("starts held when the frame is already in its final state", () => {
        const { root } = frame();
        root.dataset.step = "end";
        const phases: Phase[] = [];
        createDirector(root, (phase) => phases.push(phase));
        expect(phases).toEqual(["done"]);
    });
});
