import {
    frameMinHeight,
    pageHeightEstimate,
    resolveFloor,
    SettledTableBody,
    shouldAnimateHeight,
    StableHeight,
    type StableHeightPage,
} from "@raayti/panel-kit";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROW_HEIGHTS } from "./data-grid/types";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * jsdom has no layout. The frame's height is modelled as the browser would compute it: an explicit
 * `height` wins, otherwise the content's natural height raised to the `min-height` floor (which the
 * hook writes as `Npx` or `max(Apx, Bpx)`).
 */
let natural = 0;
function px(value: string): number {
    const numbers = [...value.matchAll(/([\d.]+)px/g)].map((match) => Number(match[1]));
    if (numbers.length === 0) return 0;
    return value.startsWith("min(") ? Math.min(...numbers) : Math.max(...numbers);
}
function frameHeight(el: HTMLElement): number {
    if (el.style.height.endsWith("px")) return px(el.style.height);
    return Math.max(natural, px(el.style.minHeight));
}

let reducedMotion = false;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    natural = 0;
    reducedMotion = false;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        const height = this.dataset.slot === "stable-height" ? frameHeight(this) : 0;
        return { height, width: 0, top: 0, left: 0, right: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    window.matchMedia = ((query: string) => ({
        matches: query.includes("reduce") && reducedMotion,
        media: query,
        addEventListener() {},
        removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

interface FrameProps {
    busy: boolean;
    hold?: boolean;
    page?: StableHeightPage;
    minHeight?: string | number;
    settle?: "height" | "slide";
}

function render(props: FrameProps, height: number) {
    natural = height;
    act(() =>
        root.render(
            <>
                <StableHeight {...props}>
                    <table>
                        <SettledTableBody>
                            <tr>
                                <td>row</td>
                            </tr>
                        </SettledTableBody>
                    </table>
                </StableHeight>
                <nav data-testid="pager" />
            </>,
        ),
    );
    return container.querySelector<HTMLElement>("[data-slot=stable-height]")!;
}

function endTransition(el: HTMLElement) {
    const event = new Event("transitionend");
    Object.defineProperty(event, "propertyName", { value: "height" });
    act(() => el.dispatchEvent(event));
}

describe("StableHeight", () => {
    it("leaves the frame alone while nothing is switching", () => {
        const el = render({ busy: false }, 400);
        expect(el.style.height).toBe("");
        expect(el.style.minHeight).toBe("");
        expect(el.style.overflow).toBe("");
    });

    it("freezes the frame at its measured height while a switch is in flight", () => {
        render({ busy: false }, 500);
        render({ busy: true }, 500);
        /** Whatever the content does mid-switch (an error row, a swapped state), the frame holds. */
        const el = render({ busy: true }, 180);
        expect(el.style.height).toBe("500px");
        expect(el.style.overflow).toBe("clip");
    });

    it("eases from the frozen height to the new one when the rows land, then lets go", () => {
        render({ busy: false }, 500);
        render({ busy: true }, 500);
        const el = render({ busy: false }, 200);
        expect(el.style.height).toBe("200px");
        expect(el.style.transition).toContain("height");
        expect(el.style.transition).toContain("--duration-regular");

        endTransition(el);
        expect(el.style.height).toBe("");
        expect(el.style.transition).toBe("");
        expect(el.style.overflow).toBe("");
    });

    it("slides the followers from their old place instead of easing the frame in slide mode", () => {
        vi.useFakeTimers();
        render({ busy: false, settle: "slide" }, 500);
        render({ busy: true, settle: "slide" }, 500);
        const el = render({ busy: false, settle: "slide" }, 200);
        const pager = container.querySelector<HTMLElement>("[data-testid=pager]")!;
        expect(el.style.height).toBe("");
        expect(el.style.transition).toBe("");
        expect(pager.style.transition).toContain("transform");

        act(() => vi.advanceTimersByTime(1000));
        expect(pager.style.transform).toBe("");
        expect(pager.style.transition).toBe("");
        vi.useRealTimers();
    });

    it("settles instantly under prefers-reduced-motion", () => {
        reducedMotion = true;
        render({ busy: false }, 500);
        render({ busy: true }, 500);
        const el = render({ busy: false }, 200);
        expect(el.style.height).toBe("");
        expect(el.style.transition).toBe("");
    });

    it("keeps the replaced height when a switch lands on an empty result", () => {
        render({ busy: false }, 520);
        render({ busy: true }, 520);
        const el = render({ busy: false, hold: true }, 140);
        expect(el.style.minHeight).toBe("520px");
        expect(el.style.height).toBe("");
        expect(el.style.transition).toBe("");
    });

    it("lets an empty first load stay compact", () => {
        const el = render({ busy: false, hold: true }, 140);
        expect(el.style.minHeight).toBe("");
    });

    it("releases the held height once a later switch lands on rows", () => {
        render({ busy: false }, 520);
        render({ busy: true }, 520);
        render({ busy: false, hold: true }, 140);
        render({ busy: true, hold: true }, 140);
        const el = render({ busy: false }, 260);
        expect(el.style.minHeight).toBe("");
        expect(el.style.height).toBe("260px");
    });

    it("reserves the measured full page while the total exceeds one page", () => {
        render({ busy: false, page: { rows: 25, limit: 25, total: 652 } }, 548);
        render({ busy: true, page: { rows: 25, limit: 25, total: 652 } }, 548);
        const el = render({ busy: false, page: { rows: 2, limit: 25, total: 652 } }, 160);
        expect(el.style.minHeight).toBe("548px");
        expect(el.style.height).toBe("");
        expect(el.style.transition).toBe("");
    });

    it("falls back to the estimate until a full page has been measured", () => {
        const el = render({ busy: false, page: { rows: 2, limit: 25, total: 652 }, minHeight: "700px" }, 160);
        expect(el.style.minHeight).toBe("700px");
    });

    it("lets a list that fits on one page stay compact", () => {
        render({ busy: false, page: { rows: 25, limit: 25, total: 90 } }, 548);
        render({ busy: true, page: { rows: 25, limit: 25, total: 90 } }, 548);
        const el = render({ busy: false, page: { rows: 4, limit: 25, total: 4 }, minHeight: "700px" }, 240);
        expect(el.style.minHeight).toBe("");
        expect(el.style.height).toBe("240px");
    });

    it("remounts settled table bodies when a new view lands, not while it loads", () => {
        render({ busy: false }, 300);
        const first = container.querySelector("tbody");
        render({ busy: true }, 300);
        expect(container.querySelector("tbody")).toBe(first);
        render({ busy: false }, 300);
        expect(container.querySelector("tbody")).not.toBe(first);
    });
});

describe("stable-height helpers", () => {
    it("estimates a full page, capped when the rows area is capped", () => {
        expect(pageHeightEstimate({ limit: 25, rowHeight: 48, chrome: 40 })).toBe("1240px");
        expect(pageHeightEstimate({ limit: 25, rowHeight: 56, chrome: 44, cap: "calc(100dvh - 22rem)" })).toBe(
            "min(1444px, calc(100dvh - 22rem))",
        );
    });

    it("reserves a page at the table's row height: one-line 44px or two-line 56px rows under the 40px header", () => {
        expect(pageHeightEstimate({ limit: 20, rowHeight: ROW_HEIGHTS.cozy[1], chrome: 40 })).toBe("920px");
        expect(pageHeightEstimate({ limit: 20, rowHeight: ROW_HEIGHTS.cozy[2], chrome: 40 })).toBe("1160px");
    });

    it.each([
        { page: undefined, minHeight: 300, measured: null, floor: 300 },
        { page: { rows: 4, limit: 25, total: 4 }, minHeight: "900px", measured: null, floor: undefined },
        { page: { rows: 25, limit: 25, total: 25 }, minHeight: "900px", measured: null, floor: undefined },
        { page: { rows: 3, limit: 25, total: 26 }, minHeight: "900px", measured: null, floor: "900px" },
        { page: { rows: 3, limit: 25, total: 26 }, minHeight: "900px", measured: { limit: 25, px: 548 }, floor: 548 },
        { page: { rows: 3, limit: 50, total: 120 }, minHeight: "900px", measured: { limit: 25, px: 548 }, floor: "900px" },
        { page: { rows: 0, limit: 0, total: 10 }, minHeight: "900px", measured: null, floor: undefined },
    ])("floors $page at $floor", ({ page, minHeight, measured, floor }) => {
        expect(resolveFloor(page, minHeight, measured)).toBe(floor);
    });

    it.each([
        { floor: undefined, held: null, css: "" },
        { floor: 300, held: null, css: "300px" },
        { floor: "min(900px, 50dvh)", held: null, css: "min(900px, 50dvh)" },
        { floor: undefined, held: 420, css: "420px" },
        { floor: 300, held: 420, css: "max(300px, 420px)" },
        { floor: 300, held: 0, css: "300px" },
    ])("min-height of floor $floor with held $held is '$css'", ({ floor, held, css }) => {
        expect(frameMinHeight(floor, held)).toBe(css);
    });

    it.each([
        { from: 500, to: 200, reduced: false, animate: true },
        { from: 200, to: 500, reduced: false, animate: true },
        { from: 500, to: 500.4, reduced: false, animate: false },
        { from: 500, to: 499, reduced: false, animate: true },
        { from: 500, to: 200, reduced: true, animate: false },
    ])("animates $from → $to (reduced: $reduced): $animate", ({ from, to, reduced, animate }) => {
        expect(shouldAnimateHeight(from, to, reduced)).toBe(animate);
    });
});
