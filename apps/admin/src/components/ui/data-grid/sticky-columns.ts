import type { CSSProperties } from "react";

import { cn } from "#/lib/utils";

import { columnSizeVar } from "./column-resize";

/**
 * Sticky-column business logic for the admin DataTable. Lives in its own file so the data-table
 * stays focused on render mechanics and consumers can `import { … } from "./sticky-columns"` when
 * they need to know whether a given column is pinned, where it sits, and which one is the edge
 * that should draw the scroll shadow.
 *
 * Design notes:
 *
 * - **Inline-axis only.** All "start" / "end" terms refer to the *inline* axis, so RTL flips for
 *   free via CSS logical properties (`inset-inline-start`). Don't translate to left/right.
 *
 * - **Offsets are sums of the column width variables.** The plan records which earlier-pinned
 *   columns on the same side sit between a column and its edge, and the cell's inset is the
 *   `calc()` sum of their `--col-<id>-size` variables: the second pinned column lands at
 *   `inset-inline-start: var(--col-first-size)`, the third at the sum of the first two, and so
 *   on. Resizing a pinned column therefore moves the rest of its cluster with no re-render.
 *
 * - **Only the edge column draws the shadow.** When several adjacent columns are pinned to the
 *   same side, only the one closest to the scrollable band is "the edge". The interior columns
 *   sit *behind* the edge column visually, so painting a shadow on each of them produces the
 *   stack-of-receipts effect the user reported — we mark only the edge column with
 *   `data-sticky-edge-position="edge"` and let the data-table render the shadow exclusively
 *   when that attribute is present.
 */

export type StickySide = "start" | "end";

export interface StickyConfig {
    /** Column ids pinned to the inline-start edge, in display order. */
    start?: string[];
    /** Column ids pinned to the inline-end edge, in display order. */
    end?: string[];
}

export interface StickyPlacement {
    side: StickySide;
    /** Pixels offset from the pinned side. 0 for the first pinned column on each side. */
    offsetPx: number;
    /**
     * The pinned columns between this one and its edge of the table, whose widths add up to
     * {@link offsetPx}. Cells render the offset from their width variables (see {@link stickyInset}).
     */
    offsetColumns: string[];
    /**
     * `true` when this column is the last pinned one on its side before transitioning to
     * scrollable content. Only edge columns paint the scroll shadow; interior pinned columns
     * sit behind the edge and don't need their own shadow.
     */
    isEdge: boolean;
    /** Z-index applied to the cell. Higher = wins stacking ties; the edge wins over interior. */
    zIndex: number;
}

export type StickyPlan = ReadonlyMap<string, StickyPlacement>;

/** Pinning a table gets when its page sets none: selection + favourite at the start, actions at the end. */
export const DEFAULT_STICKY_CONFIG: Required<StickyConfig> = { start: ["select", "favorite"], end: ["actions"] };

/** Minimum column descriptor needed to plan stickiness. */
export interface PlannableColumn {
    id: string;
    /** Explicit width in pixels. Sticky columns without an explicit size land at offset 0. */
    size?: number | undefined;
    /**
     * Optional per-column override. When set on a `meta.sticky` value, the column joins the
     * sticky cluster even if it's not in the {@link StickyConfig} list. Used for tests + opt-in.
     */
    metaSticky?: StickySide | undefined;
}

const Z_EDGE_CELL = 11;
const Z_INTERIOR_CELL = 10;
const Z_EDGE_HEADER = 21;
const Z_INTERIOR_HEADER = 20;

/**
 * Resolves a side ordering from {@link StickyConfig} into a list of column ids that actually
 * exist among the visible columns, in display order. Columns referenced in the config but
 * absent from the visible set are dropped (e.g. column visibility toggled them off).
 */
function visibleStickyIds(visibleColumns: PlannableColumn[], wanted: string[] | undefined, side: StickySide): string[] {
    const visibleIds = new Set(visibleColumns.map((c) => c.id));
    const result: string[] = [];
    if (wanted !== undefined) {
        for (const id of wanted) {
            if (visibleIds.has(id)) result.push(id);
        }
    }
    /** Any column with `meta.sticky === side` that wasn't explicitly listed joins the cluster. */
    for (const col of visibleColumns) {
        if (col.metaSticky === side && !result.includes(col.id)) result.push(col.id);
    }
    return result;
}

/**
 * Build the sticky plan for the table's currently-visible columns. Returns a Map keyed by
 * column id with `{ side, offsetPx, isEdge, zIndex }`. The data-table layer reads this map to
 * apply CSS offsets, edge-only shadows, and z-index stacking.
 *
 * Edge resolution:
 *   - start side: the LAST column in the start cluster (highest accumulated offset) is the edge
 *   - end side: the FIRST column in the end cluster (encountered when scanning from the
 *     scrollable band toward the end edge) is the edge
 */
export function buildStickyPlan(visibleColumns: PlannableColumn[], config: StickyConfig): StickyPlan {
    const plan = new Map<string, StickyPlacement>();
    const byId = new Map(visibleColumns.map((c) => [c.id, c] as const));

    const startIds = visibleStickyIds(visibleColumns, config.start, "start");
    let startOffset = 0;
    for (let i = 0; i < startIds.length; i += 1) {
        const id = startIds[i];
        const col = byId.get(id);
        const size = col?.size ?? 0;
        const isEdge = i === startIds.length - 1;
        plan.set(id, {
            side: "start",
            offsetPx: startOffset,
            offsetColumns: startIds.slice(0, i),
            isEdge,
            zIndex: isEdge ? Z_EDGE_CELL : Z_INTERIOR_CELL,
        });
        startOffset += size;
    }

    const endIds = visibleStickyIds(visibleColumns, config.end, "end");
    let endOffset = 0;
    for (let i = endIds.length - 1; i >= 0; i -= 1) {
        const id = endIds[i];
        const col = byId.get(id);
        const size = col?.size ?? 0;
        const isEdge = i === 0;
        plan.set(id, {
            side: "end",
            offsetPx: endOffset,
            offsetColumns: endIds.slice(i + 1),
            isEdge,
            zIndex: isEdge ? Z_EDGE_CELL : Z_INTERIOR_CELL,
        });
        endOffset += size;
    }

    return plan;
}

/**
 * The inset of a pinned cell from its side of the table: the `calc()` sum of the width variables of
 * the pinned columns before it, so a resize commit (or a live drag that writes a variable) moves
 * the cluster without touching any cell's inline style.
 */
export function stickyInset(placement: StickyPlacement): string {
    if (placement.offsetColumns.length === 0) return "0px";
    const sum = placement.offsetColumns.map((id) => `var(${columnSizeVar(id)}, 0)`).join(" + ");
    return `calc((${sum}) * 1px)`;
}

/**
 * Tailwind classes applied to a sticky cell (`<td>`). Inline `<th>` headers use
 * {@link resolveStickyHeader} instead — they need a higher z-index and a different background
 * so the header row stays opaque when scrolled under.
 *
 * The header background is opaque on purpose: a translucent `backdrop-blur` on every sticky
 * header made the browser re-blur the rows scrolling beneath each one on every frame.
 *
 * A body cell inherits the row's opaque fill (`bg-card` / `bg-selected`) AND its state layer: the
 * translucent `--accent` hover is painted as a one-colour gradient IMAGE on the row (`--accent` is
 * translucent by design, one token for every plane), so the pinned cell repaints it over its own
 * opaque colour and nothing scrolled behind bleeds through.
 */
const STICKY_CELL_BASE = "sticky bg-inherit [background-image:inherit]";

/** Opaque header surface (spec §4.6): the inset well, so nothing behind the header shows through. */
export const HEADER_SURFACE_CLASS = "bg-inset";

/**
 * The header's bottom rule: a 1px `--border-strong` line painted as a background image on each `<th>`,
 * so it travels with a sticky header, and a pinned cell's fade (which inherits the image) carries it
 * across. (An inset box-shadow went unpainted on the horizontally pinned header cell.)
 */
export const HEADER_RULE_CLASS = "bg-[linear-gradient(to_top,var(--color-border-strong)_1px,transparent_1px)]";

/**
 * Header row of a hand-rolled admin `<table>` (workbenches, media, import / export histories): the
 * same band as the grid's header, 40px on the inset surface with its rule on every `<th>` so it
 * survives a sticky `<thead>`.
 */
export const HEAD_ROW_CLASS =
    "h-10 bg-inset text-meta text-muted-foreground [&>th]:bg-[linear-gradient(to_top,var(--color-border-strong)_1px,transparent_1px)]";

const STICKY_HEADER_BASE = `sticky ${HEADER_SURFACE_CLASS}`;

/**
 * Inline-axis shadow that paints *only* when the cell is the edge AND the scroll container
 * has content hidden in the corresponding direction. The scroll container carries
 * `data-x-scroll-start` / `data-x-scroll-end`, toggled by the data-table's scroll-edge watcher only
 * when they flip, and a plain descendant selector keys the shadow's opacity off them —
 * so a row windowed in mid-scroll gets the right shadow from CSS alone, and no per-cell attribute
 * is rewritten on scroll. An attribute selector restyles only the edge cells when it flips; an
 * inherited custom property on the container restyled every element of the grid instead. (A grid
 * nested in another grid's scroll container would also see the outer attributes; none is today.)
 *
 * Both clusters cast one: the start edge column when content is scrolled away behind the start
 * cluster, the end edge column when more content waits behind the end cluster. Each tells the
 * operator there is more to scroll toward that side, so the shadow only shows while there is.
 * Dark mode shades from the `--overlay` scrim instead: a foreground tint on near-black reads as a
 * glow, not a shadow.
 */
const SHADOW_START_EDGE =
    "after:pointer-events-none after:absolute after:inset-y-0 after:end-0 after:w-2 after:bg-gradient-to-l after:from-border-strong after:to-transparent dark:after:from-overlay after:opacity-0 [[data-x-scroll-start]_&]:after:opacity-100 after:transition-opacity after:rtl:bg-gradient-to-r";

const SHADOW_END_EDGE =
    "after:pointer-events-none after:absolute after:inset-y-0 after:start-0 after:w-2 after:bg-gradient-to-r after:from-border-strong after:to-transparent dark:after:from-overlay after:opacity-0 [[data-x-scroll-end]_&]:after:opacity-100 after:transition-opacity after:rtl:bg-gradient-to-l";

/** Only the edge column of a cluster casts the shadow; interior pinned columns sit flat behind it. */
function shadowFor(placement: StickyPlacement): string | undefined {
    if (!placement.isEdge) return undefined;
    return placement.side === "start" ? SHADOW_START_EDGE : SHADOW_END_EDGE;
}

export interface StickyCellAttrs {
    className: string;
    style: CSSProperties;
    /** Data attributes the data-table merges onto the cell element. */
    dataAttrs: {
        "data-sticky": StickySide;
        "data-sticky-edge-position": "edge" | "interior";
    };
}

/**
 * Resolve render-time class + style + data attrs for a sticky cell (body row). Returns
 * `undefined` for non-sticky columns so consumers can `cell == null ? defaultClass : merge(...)`.
 */
export function resolveStickyCell(placement: StickyPlacement | undefined): StickyCellAttrs | undefined {
    if (placement === undefined) return undefined;
    const inset = stickyInset(placement);
    return {
        /**
         * Don't emit `relative` here. The data-table cell already adds `relative` from its base
         * class string, and tailwind-merge collapses two position utilities to the LAST one —
         * which used to be `relative`, silently overriding `sticky` and making the cell not
         * actually pin. `position: sticky` *is* itself a positioned context, so the cell's
         * `before:` pseudo-divider still anchors correctly when we drop `relative` from the
         * sticky helper and apply `sticky` LAST in the merge.
         */
        className: cn(STICKY_CELL_BASE, shadowFor(placement)),
        style: {
            insetInlineStart: placement.side === "start" ? inset : undefined,
            insetInlineEnd: placement.side === "end" ? inset : undefined,
            zIndex: placement.zIndex,
        },
        dataAttrs: {
            "data-sticky": placement.side,
            "data-sticky-edge-position": placement.isEdge ? "edge" : "interior",
        },
    };
}

/** Header counterpart — same offsets but a higher z-index + opaque header background. */
export function resolveStickyHeader(placement: StickyPlacement | undefined): StickyCellAttrs | undefined {
    if (placement === undefined) return undefined;
    const inset = stickyInset(placement);
    return {
        className: cn(STICKY_HEADER_BASE, shadowFor(placement)),
        style: {
            insetInlineStart: placement.side === "start" ? inset : undefined,
            insetInlineEnd: placement.side === "end" ? inset : undefined,
            zIndex: placement.isEdge ? Z_EDGE_HEADER : Z_INTERIOR_HEADER,
        },
        dataAttrs: {
            "data-sticky": placement.side,
            "data-sticky-edge-position": placement.isEdge ? "edge" : "interior",
        },
    };
}
