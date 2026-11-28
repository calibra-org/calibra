import type { RefObject } from "react";

/**
 * How a column moves on screen. Every header and body cell carries `data-col="<id>"`, so a single
 * rule in the grid's own `<style>` element translates the whole column (header and every row)
 * without React reconciling a row. A pointer drag rewrites that rule as the pointer moves; a move
 * from the keyboard or a menu animates from where the columns were to where they land (FLIP).
 *
 * Every position is read with `getBoundingClientRect()` relative to the element that wraps the
 * `<table>`, so the arithmetic is physical (left → right) and holds unchanged under `dir="rtl"`,
 * and the wrapper scrolling with the table makes the slots immune to horizontal scroll.
 *
 * The pure helpers below are exported for the unit suite; {@link ColumnMotion} is the DOM shell.
 */

/** One movable column at drag start: its physical left edge (wrapper-relative) and width. */
export interface ColumnSlot {
    id: string;
    left: number;
    width: number;
}

/**
 * The index the dragged column lands on among the movable columns, given how far (`dx`, physical
 * pixels) it has travelled. A neighbour counts as "before" once the dragged column's centre has
 * crossed the neighbour's centre in reading order.
 */
export function resolveDropIndex(slots: readonly ColumnSlot[], from: number, dx: number, rtl: boolean): number {
    const me = slots[from];
    if (me === undefined) return from;
    const center = me.left + me.width / 2 + dx;
    let count = 0;
    for (let index = 0; index < slots.length; index += 1) {
        if (index === from) continue;
        const other = slots[index];
        const otherCenter = other.left + other.width / 2;
        if (rtl ? otherCenter > center : otherCenter < center) count += 1;
    }
    return count;
}

/**
 * How far (physical px) the movable column at `index` slides to open a gap for the dragged
 * column travelling from `from` to `to`. Columns the dragged one passes slide one dragged-width
 * back toward where it came from; everything else stays put.
 */
export function resolveShift(index: number, from: number, to: number, draggedWidth: number, rtl: boolean): number {
    const towardStart = rtl ? draggedWidth : -draggedWidth;
    if (from < index && index <= to) return towardStart;
    if (to <= index && index < from) return -towardStart;
    return 0;
}

/**
 * Physical x (wrapper-relative) of the drop line: the reading-start edge of the slot the dragged
 * column will occupy, measured through the widths of the columns that end up before it.
 */
export function resolveIndicatorX(slots: readonly ColumnSlot[], from: number, to: number, rtl: boolean): number {
    if (slots.length === 0) return 0;
    let before = 0;
    let seen = 0;
    for (let index = 0; index < slots.length && seen < to; index += 1) {
        if (index === from) continue;
        before += slots[index].width;
        seen += 1;
    }
    if (rtl) {
        const right = Math.max(...slots.map((slot) => slot.left + slot.width));
        return right - before;
    }
    const left = Math.min(...slots.map((slot) => slot.left));
    return left + before;
}

/**
 * Moves `id` to position `to` among the `movable` ids (the visible, unpinned columns in display
 * order) and writes the result back into the full `order`, leaving every other id — pinned or
 * hidden — in the slot it already had.
 */
export function reorderMovable(order: readonly string[], movable: readonly string[], id: string, to: number): string[] {
    const from = movable.indexOf(id);
    if (from === -1) return [...order];
    const target = Math.max(0, Math.min(movable.length - 1, to));
    if (target === from) return [...order];
    const moved = movable.filter((x) => x !== id);
    moved.splice(target, 0, id);
    const members = new Set(movable);
    let cursor = 0;
    return order.map((x) => {
        if (!members.has(x)) return x;
        const next = moved[cursor];
        cursor += 1;
        return next;
    });
}

export type ColumnMoveKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";

/**
 * Where an `Alt+Shift+<key>` keyboard move sends the column at `index` among `count` movable
 * columns. Arrows follow the screen (←/→ are physical, so under RTL ← steps toward the end);
 * Home/End follow the reading direction. `null` when the key would not move it.
 */
export function resolveKeyboardMove(index: number, count: number, key: string, rtl: boolean): number | null {
    if (count < 2 || index < 0 || index >= count) return null;
    let target: number;
    if (key === "Home") target = 0;
    else if (key === "End") target = count - 1;
    else if (key === "ArrowLeft") target = index + (rtl ? 1 : -1);
    else if (key === "ArrowRight") target = index + (rtl ? -1 : 1);
    else return null;
    if (target < 0 || target >= count || target === index) return null;
    return target;
}

/** Per-column translate (px) that puts each column back where `before` had it — the "invert" of FLIP. */
export function resolveFlipDeltas(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): Map<string, number> {
    const out = new Map<string, number>();
    for (const [id, now] of after) {
        const was = before.get(id);
        if (was === undefined) continue;
        const dx = Math.round(was - now);
        if (dx !== 0) out.set(id, dx);
    }
    return out;
}

interface DragSession {
    id: string;
    slots: ColumnSlot[];
    from: number;
    to: number;
    rtl: boolean;
    /** Wrapper's viewport left at drag start; its drift is the table scrolling under the pointer. */
    origin: number;
    lastDelta: number;
}

const FALLBACK_SETTLE_MS = 200;

function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Reads `--duration-regular` (the motion token in `globals.css`) in ms so the cleanup timer matches the CSS. */
function settleMs(): number {
    if (typeof document === "undefined") return FALLBACK_SETTLE_MS;
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--duration-regular").trim();
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) return FALLBACK_SETTLE_MS;
    return raw.endsWith("ms") ? parsed : parsed * 1000;
}

function quote(value: string): string {
    return `"${CSS.escape(value)}"`;
}

export interface ColumnMotionResult {
    id: string;
    to: number;
    before: Map<string, number>;
}

/**
 * Imperative column-motion engine for one grid. Owns no React state: it writes CSS into the grid's
 * `<style>` element and positions the drop line, so a drag costs one style recalc per pointer move
 * and zero renders.
 */
export class ColumnMotion {
    private session: DragSession | null = null;
    private settleTimer = 0;

    constructor(
        private readonly grid: string,
        private readonly styleRef: RefObject<HTMLStyleElement | null>,
        private readonly wrapperRef: RefObject<HTMLElement | null>,
        private readonly indicatorRef: RefObject<HTMLElement | null>,
    ) {}

    get dragging(): boolean {
        return this.session !== null;
    }

    private selector(id: string, tag: "" | "th" | "td" = ""): string {
        return `[data-grid=${quote(this.grid)}] ${tag}[data-col=${quote(id)}]`;
    }

    private write(css: string) {
        const el = this.styleRef.current;
        if (el !== null && el.textContent !== css) el.textContent = css;
    }

    private header(id: string): HTMLElement | null {
        return this.wrapperRef.current?.querySelector<HTMLElement>(`th[data-col=${quote(id)}]`) ?? null;
    }

    /** Viewport left edge of every header now, for a FLIP after the order changes. */
    snapshot(): Map<string, number> {
        const out = new Map<string, number>();
        const wrapper = this.wrapperRef.current;
        if (wrapper === null) return out;
        for (const th of wrapper.querySelectorAll<HTMLElement>("th[data-col]")) {
            const id = th.dataset.col;
            if (id !== undefined) out.set(id, th.getBoundingClientRect().left);
        }
        return out;
    }

    /** Animates every column from where `before` had it to where it sits now. */
    flip(before: ReadonlyMap<string, number>) {
        window.clearTimeout(this.settleTimer);
        if (prefersReducedMotion()) return this.write("");
        const deltas = resolveFlipDeltas(before, this.snapshot());
        if (deltas.size === 0) return this.write("");
        const ids = [...deltas.keys()];
        this.write(ids.map((id) => `${this.selector(id)}{transform:translateX(${deltas.get(id)}px);transition:none}`).join("\n"));
        /** Force the inverted position to apply before the transition to `none` starts. */
        void this.wrapperRef.current?.offsetWidth;
        this.write(
            ids
                .map((id) => `${this.selector(id)}{transform:none;transition:transform var(--duration-regular) var(--ease-out)}`)
                .join("\n"),
        );
        this.settleTimer = window.setTimeout(() => {
            if (this.session === null) this.write("");
        }, settleMs() + 40);
    }

    /** Starts dragging `id` among the visible unpinned columns `movable` (display order). */
    start(id: string, movable: readonly string[]) {
        const wrapper = this.wrapperRef.current;
        if (wrapper === null) return;
        window.clearTimeout(this.settleTimer);
        const box = wrapper.getBoundingClientRect();
        const slots: ColumnSlot[] = [];
        for (const columnId of movable) {
            const th = this.header(columnId);
            if (th === null) continue;
            const rect = th.getBoundingClientRect();
            slots.push({ id: columnId, left: rect.left - box.left, width: rect.width });
        }
        const from = slots.findIndex((slot) => slot.id === id);
        if (from === -1) return;
        this.session = {
            id,
            slots,
            from,
            to: from,
            rtl: getComputedStyle(wrapper).direction === "rtl",
            origin: box.left,
            lastDelta: 0,
        };
        const indicator = this.indicatorRef.current;
        if (indicator !== null) indicator.style.height = `${wrapper.offsetHeight}px`;
        this.move(0);
    }

    /** The pointer moved `delta` physical pixels since the drag began. */
    move(delta: number) {
        const s = this.session;
        const wrapper = this.wrapperRef.current;
        if (s === null || wrapper === null) return;
        s.lastDelta = delta;
        const drift = wrapper.getBoundingClientRect().left - s.origin;
        const dx = delta - drift;
        s.to = resolveDropIndex(s.slots, s.from, dx, s.rtl);
        const me = s.slots[s.from];
        const transition = prefersReducedMotion() ? "none" : "transform var(--duration-regular) var(--ease-out)";
        const lift = "-10px 0 18px -14px hsl(var(--foreground) / 0.35),10px 0 18px -14px hsl(var(--foreground) / 0.35)";
        const rules = [
            `[data-grid=${quote(this.grid)}]{user-select:none;cursor:grabbing}`,
            `${this.selector(s.id)}{transform:translateX(${Math.round(dx)}px);transition:none;opacity:.96;box-shadow:${lift}}`,
            `${this.selector(s.id, "td")}{position:relative;z-index:6;background-color:inherit}`,
            `${this.selector(s.id, "th")}{z-index:16}`,
        ];
        s.slots.forEach((slot, index) => {
            if (index === s.from) return;
            const shift = resolveShift(index, s.from, s.to, me.width, s.rtl);
            rules.push(`${this.selector(slot.id)}{transform:translateX(${shift}px);transition:${transition}}`);
        });
        this.write(rules.join("\n"));

        const indicator = this.indicatorRef.current;
        if (indicator !== null) {
            indicator.style.transform = `translateX(${Math.round(resolveIndicatorX(s.slots, s.from, s.to, s.rtl) - 1)}px)`;
            indicator.hidden = false;
        }
    }

    /** Re-applies the last pointer delta after a scroll moved the table under a still pointer. */
    rescroll() {
        if (this.session !== null) this.move(this.session.lastDelta);
    }

    private finish(): DragSession | null {
        const s = this.session;
        this.session = null;
        const indicator = this.indicatorRef.current;
        if (indicator !== null) indicator.hidden = true;
        return s;
    }

    /**
     * Ends the drag. Returns where the column goes (with the on-screen positions it is leaving, for
     * the FLIP once the new order renders), or `null` when it settles back where it was.
     */
    end(): ColumnMotionResult | null {
        const before = this.snapshot();
        const s = this.finish();
        this.write("");
        if (s === null) return null;
        if (s.to === s.from) {
            this.flip(before);
            return null;
        }
        return { id: s.id, to: s.to, before };
    }

    /** Abandons the drag and glides the columns back to their slots. */
    cancel() {
        const before = this.snapshot();
        this.finish();
        this.write("");
        this.flip(before);
    }

    dispose() {
        window.clearTimeout(this.settleTimer);
        this.session = null;
    }
}
