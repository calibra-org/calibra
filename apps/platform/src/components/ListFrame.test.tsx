import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ListFrame } from "./ListFrame";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** jsdom has no layout: the frame is its explicit `height`, else the content height raised to a px `min-height`. */
let natural = 0;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        const own = this.style.height.endsWith("px") ? Number.parseFloat(this.style.height) : null;
        const floor = this.style.minHeight.endsWith("px") ? Number.parseFloat(this.style.minHeight) : 0;
        const height = this.dataset.slot === "stable-height" ? (own ?? Math.max(natural, floor)) : 0;
        return { height, width: 0, top: 0, left: 0, right: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    window.matchMedia = ((query: string) => ({ matches: false, media: query })) as unknown as typeof window.matchMedia;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

function render(props: { busy: boolean; rows: number; meta?: { limit: number; total: number } }, height: number) {
    natural = height;
    act(() =>
        root.render(
            <ListFrame {...props}>
                <div>rows</div>
            </ListFrame>,
        ),
    );
    return container.querySelector<HTMLElement>("[data-slot=stable-height]")!;
}

describe("ListFrame", () => {
    it("dims and marks the previous rows busy while the next view loads", () => {
        render({ busy: false, rows: 25 }, 1240);
        const el = render({ busy: true, rows: 25 }, 1240);
        expect(el.getAttribute("aria-busy")).toBe("true");
        expect(el.className).toContain("opacity-60");
        expect(el.style.height).toBe("1240px");
    });

    it("keeps the replaced height when a tab switch lands on no rows", () => {
        render({ busy: false, rows: 25, meta: { limit: 25, total: 87 } }, 1240);
        render({ busy: true, rows: 25, meta: { limit: 25, total: 87 } }, 1240);
        const el = render({ busy: false, rows: 0, meta: { limit: 25, total: 0 } }, 200);
        expect(el.getAttribute("aria-busy")).toBeNull();
        expect(el.style.minHeight).toBe("1240px");
    });

    it("keeps a full page on a partial last page", () => {
        render({ busy: false, rows: 25, meta: { limit: 25, total: 87 } }, 1300);
        render({ busy: true, rows: 25, meta: { limit: 25, total: 87 } }, 1300);
        const el = render({ busy: false, rows: 12, meta: { limit: 25, total: 87 } }, 640);
        expect(el.style.minHeight).toBe("1300px");
    });

    it("stays compact for a list that fits on one page", () => {
        const el = render({ busy: false, rows: 3, meta: { limit: 25, total: 3 } }, 220);
        expect(el.style.minHeight).toBe("");
    });
});
