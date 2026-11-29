"use client";

import { type ComponentProps, createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";

import { TableBody } from "../table";

/** A CSS length: a number is pixels, a string is any `min-height` value (`calc(…)`, `min(…)`, …). */
export type StableHeightLength = number | string;

/** Where a paginated list stands: rows on this page, the page size, and the total across pages. */
export interface StableHeightPage {
    rows: number;
    limit: number;
    total: number;
}

export interface StableHeightOptions {
    /**
     * The list is switching views — a tab / filter / sort / page change whose rows haven't landed
     * yet (`isPlaceholderData`). While it is `true` the frame's height is frozen at what it measured
     * when the switch began, so nothing below moves during the fetch.
     */
    busy: boolean;
    /**
     * The paginated envelope behind the rows. While `total` exceeds one page, the frame never
     * settles shorter than a full page — the height it measured the last time it showed `limit`
     * rows, or `minHeight` until it has — so paginated views keep one height across pages and
     * filters and the pager stays put. A list that fits on one page stays compact.
     */
    page?: StableHeightPage;
    /**
     * With `page`: the estimated full-page height used until one has been measured. Without
     * `page`: an unconditional floor.
     */
    minHeight?: StableHeightLength;
    /**
     * The settled result is empty. A switch that lands on an empty result keeps the height of the
     * area it replaced instead of collapsing to a short "nothing found" box. A list that is empty
     * from its first load stays compact.
     */
    hold?: boolean;
    /**
     * How a settle that changes the height plays out:
     *
     * - `"height"` (default) — the frame's own height eases from old to new. Use it when what
     *   follows sits inside the same clipped card (the admin grid's pager).
     * - `"slide"` — the frame takes its new height at once and the elements after it (its following
     *   siblings) slide from where they were via `transform`. Transforms are not layout shift, so
     *   the pager glides without the browser reporting any. Use it when the followers sit outside
     *   any clipping container (a console list's pager below its panel).
     */
    settle?: "height" | "slide";
}

/** Fallback when the host has no `--duration-regular` token. */
const DURATION = "var(--duration-regular, 200ms)";
/** Decelerating curve shared by both settle modes. */
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** End-of-life guard for the settle animation when `transitionend` never fires (hidden tab, detached node). */
const SETTLE_TIMEOUT_MS = 700;

/**
 * Estimated height of a full page — `limit` rows of `rowHeight` plus the header / chrome — for
 * {@link StableHeightOptions.minHeight} before the frame has measured a real one. `cap` bounds it
 * when the rows area itself is capped (a scroll viewport with a `max-height`).
 */
export function pageHeightEstimate({
    limit,
    rowHeight,
    chrome = 0,
    cap,
}: {
    limit: number;
    rowHeight: number;
    chrome?: number;
    cap?: string;
}): string {
    const full = `${Math.max(0, limit) * rowHeight + chrome}px`;
    return cap === undefined ? full : `min(${full}, ${cap})`;
}

/**
 * The floor the settled frame keeps: nothing when the list fits on one page, the measured full-page
 * height when known (for the same page size), else the estimate. Without `page`, `minHeight` as is.
 */
export function resolveFloor(
    page: StableHeightPage | undefined,
    minHeight: StableHeightLength | undefined,
    measured: { limit: number; px: number } | null,
): StableHeightLength | undefined {
    if (page === undefined) return minHeight;
    if (page.limit <= 0 || page.total <= page.limit) return undefined;
    if (measured !== null && measured.limit === page.limit) return measured.px;
    return minHeight;
}

/** The settled frame's CSS `min-height`: the floor, the held height of the area an empty result replaced, or both. */
export function frameMinHeight(floor: StableHeightLength | undefined, heldPx: number | null): string {
    const base = typeof floor === "number" ? `${floor}px` : floor;
    if (heldPx === null || heldPx <= 0) return base ?? "";
    if (base === undefined || base === "") return `${heldPx}px`;
    return `max(${base}, ${heldPx}px)`;
}

/** Whether a settle from `from` to `to` px animates; sub-pixel changes and reduced motion apply instantly. */
export function shouldAnimateHeight(from: number, to: number, reducedMotion: boolean): boolean {
    return !reducedMotion && Math.abs(from - to) >= 1;
}

/**
 * Bump a generation each time `busy` settles (`true` → `false`). Keying a list body by it remounts
 * the rows when a new view lands, so rows that appear in both views are fresh nodes rather than old
 * nodes jumping to new positions (which the browser reports as layout shift).
 */
export function useSettleGeneration(busy: boolean): number {
    const [state, setState] = useState({ busy, generation: 0 });
    /** Adjust state during render (React's "storing information from previous renders" pattern). */
    if (state.busy !== busy) {
        const generation = state.busy && !busy ? state.generation + 1 : state.generation;
        setState({ busy, generation });
        return generation;
    }
    return state.generation;
}

/**
 * Where the follower walk stops: an ancestor that clips or scrolls its content (nothing outside it
 * moves when the frame resizes), or the page's `<main>` (the app shell around it is not content).
 */
function isClipBoundary(node: HTMLElement): boolean {
    if (node === document.body || node.tagName === "MAIN") return true;
    return getComputedStyle(node).overflowY !== "visible";
}

/**
 * Everything laid out after the frame up to the nearest clipping / scrolling ancestor — its own
 * following siblings, then each ancestor's — skipping out-of-flow nodes. What a `"slide"` settle glides.
 */
function followersOf(el: HTMLElement): HTMLElement[] {
    const out: HTMLElement[] = [];
    for (let node: HTMLElement | null = el; node !== null && node !== document.body; node = node.parentElement) {
        for (let next = node.nextElementSibling; next !== null; next = next.nextElementSibling) {
            if (!(next instanceof HTMLElement)) continue;
            const { position } = getComputedStyle(next);
            if (position !== "fixed" && position !== "absolute") out.push(next);
        }
        if (node.parentElement === null || isClipBoundary(node.parentElement)) break;
    }
    return out;
}

/**
 * FLIP the frame's followers: they jump with the layout and are put back where they were with a
 * `transform` in the same frame, then ease to rest. The browser attributes the movement to the
 * transform, so it reports no layout shift. Returns the cleanup that restores their inline styles.
 */
function slideFollowers(el: HTMLElement, delta: number, onDone: () => void): () => void {
    const followers = followersOf(el).map((node) => ({
        node,
        transform: node.style.transform,
        transition: node.style.transition,
    }));
    for (const { node } of followers) {
        node.style.transition = "none";
        node.style.transform = `translateY(${delta}px)`;
    }
    /** Commit the offset so the transition has a "from" to run off. */
    void el.offsetHeight;
    for (const { node, transform } of followers) {
        node.style.transition = `transform ${DURATION} ${EASE}`;
        node.style.transform = transform;
    }
    const cleanup = () => {
        for (const { node, transform, transition } of followers) {
            node.style.transform = transform;
            node.style.transition = transition;
        }
        onDone();
    };
    return cleanup;
}

function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * Height stability for a list frame — the element wrapping a table's rows area and its empty
 * state, above the pager. Attach `ref` to that element:
 *
 * - **Lock** — while `busy`, the frame's height is frozen at its measured height.
 * - **Animate** — when the new rows land, the frame eases from the locked height to the new one
 *   (or its followers slide, see {@link StableHeightOptions.settle}; `--duration-regular`, instant
 *   under `prefers-reduced-motion`) instead of jumping.
 * - **Reserve** — while the total exceeds one page the settled frame keeps a full page's height,
 *   and a switch that lands empty keeps the height it replaced, so the pager stays anchored.
 *
 * The frame's inline `height` / `min-height` / `overflow` / `transition` belong to this hook; don't
 * set them from React. `generation` is {@link useSettleGeneration} for the same `busy`.
 */
export function useStableHeight<E extends HTMLElement = HTMLDivElement>({
    busy,
    page,
    minHeight,
    hold = false,
    settle = "height",
}: StableHeightOptions) {
    const ref = useRef<E>(null);
    const locked = useRef<number | null>(null);
    const held = useRef<number | null>(null);
    const measured = useRef<{ limit: number; px: number } | null>(null);
    const finish = useRef<(() => void) | null>(null);
    const generation = useSettleGeneration(busy);
    const rows = page?.rows;
    const limit = page?.limit;
    const total = page?.total;

    useLayoutEffect(() => {
        const el = ref.current;
        if (el === null) return;
        if (busy) {
            if (locked.current === null) {
                finish.current?.();
                locked.current = el.getBoundingClientRect().height;
                el.style.height = `${locked.current}px`;
                el.style.overflow = "clip";
            }
            return;
        }

        finish.current?.();
        const from = locked.current;
        locked.current = null;
        const current = rows === undefined || limit === undefined || total === undefined ? undefined : { rows, limit, total };

        el.style.height = "";
        el.style.minHeight = "";
        if (current !== undefined && current.limit > 0 && current.rows >= current.limit) {
            measured.current = { limit: current.limit, px: el.getBoundingClientRect().height };
        }
        if (!hold) held.current = null;
        else if (from !== null) held.current = from;
        el.style.minHeight = frameMinHeight(resolveFloor(current, minHeight, measured.current), held.current);

        if (from === null) {
            el.style.overflow = "";
            return;
        }
        const to = el.getBoundingClientRect().height;
        if (!shouldAnimateHeight(from, to, prefersReducedMotion())) {
            el.style.overflow = "";
            return;
        }

        if (settle === "slide") {
            el.style.overflow = "";
            const cleanup = slideFollowers(el, from - to, () => {
                window.clearTimeout(slideTimer);
                finish.current = null;
            });
            const slideTimer = window.setTimeout(cleanup, SETTLE_TIMEOUT_MS);
            finish.current = cleanup;
            return;
        }

        el.style.height = `${from}px`;
        /** Commit the start height so the transition has a "from" to run off. */
        void el.offsetHeight;
        el.style.transition = `height ${DURATION} ${EASE}`;
        el.style.height = `${to}px`;

        const done = () => {
            el.removeEventListener("transitionend", onEnd);
            window.clearTimeout(timer);
            el.style.transition = "";
            el.style.height = "";
            el.style.overflow = "";
            finish.current = null;
        };
        const onEnd = (event: TransitionEvent) => {
            if (event.target === el && event.propertyName === "height") done();
        };
        el.addEventListener("transitionend", onEnd);
        const timer = window.setTimeout(done, SETTLE_TIMEOUT_MS);
        finish.current = done;
    }, [busy, rows, limit, total, minHeight, hold, settle]);

    useEffect(() => () => finish.current?.(), []);

    return { ref, generation };
}

const SettleGenerationContext = createContext(0);

export interface StableHeightProps extends Omit<ComponentProps<"div">, "ref" | "style">, StableHeightOptions {}

/**
 * The list frame as a component: a `<div>` running {@link useStableHeight}. Wrap the table *and*
 * its empty / error state — never the pager, which sits below and stays anchored. Bodies inside
 * that render through {@link SettledTableBody} remount when a new view lands.
 */
export function StableHeight({ busy, page, minHeight, hold, settle, children, ...props }: StableHeightProps) {
    const { ref, generation } = useStableHeight<HTMLDivElement>({ busy, page, minHeight, hold, settle });
    return (
        <SettleGenerationContext value={generation}>
            <div ref={ref} data-slot="stable-height" {...props}>
                {children}
            </div>
        </SettleGenerationContext>
    );
}
StableHeight.displayName = "StableHeight";

/**
 * `TableBody` keyed by the enclosing {@link StableHeight}'s settle generation, so the rows of a new
 * view mount fresh instead of old rows sliding into new positions. Outside a frame it is a plain
 * `TableBody`.
 */
export function SettledTableBody(props: ComponentProps<typeof TableBody>) {
    const generation = useContext(SettleGenerationContext);
    return <TableBody key={generation} {...props} />;
}
SettledTableBody.displayName = "SettledTableBody";
