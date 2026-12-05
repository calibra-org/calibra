import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BEAT_EVENT, playInView, type ScriptBeat } from "./in-view-script";

/**
 * The shared shot clock (PLAN §3.5): it waits for 40% of the stage, plays the beats once,
 * accumulates `data-seen`, freezes when the stage leaves or the tab hides, and never runs under
 * reduced motion or Save-Data. jsdom has no IntersectionObserver or matchMedia; both are stood in.
 */
let observe: (ratio: number, coveredHeight?: number) => void;
let disconnected = 0;

class FakeObserver {
    constructor(callback: (entries: { intersectionRatio: number; intersectionRect: { height: number } }[]) => void) {
        observe = (ratio, coveredHeight = 0) =>
            callback([{ intersectionRatio: ratio, intersectionRect: { height: coveredHeight } }]);
    }
    observe() {}
    disconnect() {
        disconnected += 1;
    }
}

const BEATS: readonly ScriptBeat[] = [
    { step: "a", at: 600 },
    { step: "b", at: 900 },
    { step: "c", at: 1600 },
];

function setMotion(reduce: boolean) {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduce") }));
}

function stage() {
    const root = document.createElement("div");
    document.body.append(root);
    return root;
}

beforeEach(() => {
    disconnected = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    setMotion(false);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute("data-save-data");
    document.body.replaceChildren();
});

describe("in-view script", () => {
    it("waits until 40% of the stage is visible", () => {
        const root = stage();
        playInView(root, BEATS);
        observe(0.3);
        vi.advanceTimersByTime(10_000);
        expect(root.hasAttribute("data-seen")).toBe(false);
        observe(0.4);
        vi.advanceTimersByTime(599);
        expect(root.hasAttribute("data-seen")).toBe(false);
        vi.advanceTimersByTime(1);
        expect(root.getAttribute("data-seen")).toBe("a");
    });

    it("starts a stage taller than the screen once it covers 40% of the viewport", () => {
        const root = stage();
        playInView(root, BEATS);
        observe(0.25, window.innerHeight * 0.5);
        vi.advanceTimersByTime(600);
        expect(root.getAttribute("data-seen")).toBe("a");
    });

    it("accumulates every beat, holds the last step and stops observing", () => {
        const root = stage();
        playInView(root, BEATS);
        observe(1);
        vi.advanceTimersByTime(1600);
        expect(root.getAttribute("data-seen")).toBe("a b c");
        expect(root.getAttribute("data-step")).toBe("c");
        expect(disconnected).toBe(1);
        observe(0);
        observe(1);
        vi.advanceTimersByTime(10_000);
        expect(root.getAttribute("data-seen")).toBe("a b c");
    });

    it("announces each beat before the stylesheet sees it", () => {
        const root = stage();
        const heard: { step: string; seenBefore: string | null }[] = [];
        root.addEventListener(BEAT_EVENT, (event) => {
            heard.push({ step: (event as CustomEvent<string>).detail, seenBefore: root.getAttribute("data-seen") });
        });
        playInView(root, BEATS);
        observe(0.5);
        vi.advanceTimersByTime(2000);
        expect(heard).toEqual([
            { step: "a", seenBefore: null },
            { step: "b", seenBefore: "a" },
            { step: "c", seenBefore: "a b" },
        ]);
    });

    it("freezes below 10% visible and resumes where it stopped once back at 40%", () => {
        const root = stage();
        playInView(root, BEATS);
        observe(1);
        vi.advanceTimersByTime(700);
        observe(0.05);
        expect(root.hasAttribute("data-paused")).toBe(true);
        vi.advanceTimersByTime(5000);
        expect(root.getAttribute("data-seen")).toBe("a");
        observe(0.2);
        vi.advanceTimersByTime(5000);
        expect(root.getAttribute("data-seen")).toBe("a");
        observe(0.5);
        expect(root.hasAttribute("data-paused")).toBe(false);
        vi.advanceTimersByTime(199);
        expect(root.getAttribute("data-seen")).toBe("a");
        vi.advanceTimersByTime(1);
        expect(root.getAttribute("data-seen")).toBe("a b");
    });

    it("freezes while the tab is hidden", () => {
        const root = stage();
        playInView(root, BEATS);
        observe(1);
        vi.advanceTimersByTime(300);
        const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        document.dispatchEvent(new Event("visibilitychange"));
        vi.advanceTimersByTime(5000);
        expect(root.hasAttribute("data-seen")).toBe(false);
        visibility.mockReturnValue("visible");
        document.dispatchEvent(new Event("visibilitychange"));
        vi.advanceTimersByTime(300);
        expect(root.getAttribute("data-seen")).toBe("a");
    });

    it("never starts under reduced motion: the stylesheet shows the final state", () => {
        setMotion(true);
        const root = stage();
        playInView(root, BEATS);
        vi.advanceTimersByTime(10_000);
        expect(root.hasAttribute("data-seen")).toBe(false);
    });

    it("never starts under Save-Data and marks the document for the stylesheet", () => {
        vi.stubGlobal("navigator", { ...navigator, connection: { saveData: true } });
        const root = stage();
        playInView(root, BEATS);
        vi.advanceTimersByTime(10_000);
        expect(root.hasAttribute("data-seen")).toBe(false);
        expect(document.documentElement.hasAttribute("data-save-data")).toBe(true);
    });

    it("stops the clock when disposed", () => {
        const root = stage();
        const dispose = playInView(root, BEATS);
        observe(1);
        dispose();
        vi.advanceTimersByTime(10_000);
        expect(root.hasAttribute("data-seen")).toBe(false);
    });
});
