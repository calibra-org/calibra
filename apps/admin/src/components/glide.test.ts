import { glideDuration, glideEase, glideIntoView } from "@raayti/panel-kit/glide";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let frames: FrameRequestCallback[] = [];
let scroller: HTMLDivElement;
let target: HTMLElement;
let reduced = false;

const frame = (now: number) => frames.splice(0).forEach((run) => run(now));

beforeEach(() => {
    frames = [];
    reduced = false;
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
    scroller = document.createElement("div");
    scroller.style.overflowY = "auto";
    target = document.createElement("p");
    scroller.append(target);
    document.body.append(scroller);
    Object.defineProperties(scroller, { scrollHeight: { value: 3000 }, clientHeight: { value: 500 } });
    scroller.scrollTo = (({ top }: ScrollToOptions) => {
        scroller.scrollTop = top ?? 0;
    }) as typeof scroller.scrollTo;
    scroller.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    target.getBoundingClientRect = () => ({ top: 1000 - scroller.scrollTop, bottom: 1100 - scroller.scrollTop }) as DOMRect;
});
afterEach(() => {
    scroller.remove();
    vi.unstubAllGlobals();
});

describe("glideIntoView", () => {
    it("eases from where the page is to the target and stops there", () => {
        glideIntoView(target);
        frame(0);
        expect(scroller.scrollTop).toBe(0);
        for (let now = 16; now <= 208; now += 16) frame(now);
        expect(scroller.scrollTop).toBeGreaterThan(0);
        expect(scroller.scrollTop).toBeLessThan(1000);
        for (let now = 224; now <= 800; now += 16) frame(now);
        expect(scroller.scrollTop).toBe(1000);
        expect(frames).toHaveLength(0);
    });

    it("does not leap to catch up after a slow frame", () => {
        glideIntoView(target);
        frame(0);
        frame(2000);
        expect(scroller.scrollTop).toBeLessThan(100);
    });

    it("lets go as soon as the person scrolls", () => {
        glideIntoView(target);
        frame(0);
        frame(100);
        const held = scroller.scrollTop;
        window.dispatchEvent(new Event("wheel"));
        frame(300);
        expect(scroller.scrollTop).toBe(held);
        expect(frames).toHaveLength(0);
    });

    it("is instant under reduced motion", () => {
        reduced = true;
        glideIntoView(target);
        expect(scroller.scrollTop).toBe(1000);
        expect(frames).toHaveLength(0);
    });

    it("moves only as far as `nearest` needs", () => {
        reduced = true;
        glideIntoView(target, { block: "nearest" });
        expect(scroller.scrollTop).toBe(600);
        glideIntoView(target, { block: "nearest" });
        expect(scroller.scrollTop).toBe(600);
    });

    it("stays quick and runs one way", () => {
        expect(glideDuration(10)).toBeLessThan(330);
        expect(glideDuration(90000)).toBe(650);
        const steps = Array.from({ length: 21 }, (_, index) => glideEase(index / 20));
        expect(steps[0]).toBe(0);
        expect(steps.at(-1)).toBe(1);
        expect(steps).toEqual([...steps].sort((a, b) => a - b));
    });
});
