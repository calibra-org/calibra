import { afterEach, describe, expect, it, vi } from "vitest";

import { FLIP_TIMING, flipOnBeat } from "./flip";
import { BEAT_EVENT } from "./in-view-script";

/**
 * The Composer's reorder (PLAN §3.5): on its beat, every `[data-flip]` that moved plays from its old
 * box back to its new one with `translate`. jsdom has no layout, so boxes are stubbed per element
 * and the "stylesheet" is the code that swaps them after the event, as `data-seen` would.
 */
function box(top: number, left = 0): DOMRect {
    return { top, left, width: 100, height: 40, right: left + 100, bottom: top + 40, x: left, y: top, toJSON: () => ({}) };
}

function item(root: HTMLElement, top: number) {
    const el = document.createElement("div");
    el.setAttribute("data-flip", "");
    let current = box(top);
    el.getBoundingClientRect = () => current;
    const animate = vi.fn();
    el.animate = animate as unknown as HTMLElement["animate"];
    root.append(el);
    return { el, animate, moveTo: (next: number) => (current = box(next)) };
}

afterEach(() => document.body.replaceChildren());

describe("flip on beat", () => {
    it("glides each moved element from its old place, and leaves the still ones alone", async () => {
        const root = document.createElement("div");
        document.body.append(root);
        const deals = item(root, 100);
        const best = item(root, 300);
        const still = item(root, 500);
        flipOnBeat(root, "move");
        root.dispatchEvent(new CustomEvent(BEAT_EVENT, { detail: "move" }));
        deals.moveTo(300);
        best.moveTo(100);
        await Promise.resolve();
        expect(deals.animate).toHaveBeenCalledWith([{ translate: "0px -200px" }, { translate: "0 0" }], FLIP_TIMING);
        expect(best.animate).toHaveBeenCalledWith([{ translate: "0px 200px" }, { translate: "0 0" }], FLIP_TIMING);
        expect(still.animate).not.toHaveBeenCalled();
    });

    it("ignores other beats and stops listening once disposed", async () => {
        const root = document.createElement("div");
        const row = item(root, 100);
        const dispose = flipOnBeat(root, "move");
        root.dispatchEvent(new CustomEvent(BEAT_EVENT, { detail: "lift" }));
        row.moveTo(200);
        await Promise.resolve();
        expect(row.animate).not.toHaveBeenCalled();
        dispose();
        row.moveTo(100);
        root.dispatchEvent(new CustomEvent(BEAT_EVENT, { detail: "move" }));
        row.moveTo(200);
        await Promise.resolve();
        expect(row.animate).not.toHaveBeenCalled();
    });
});
