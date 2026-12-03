/**
 * The icon picker's grid as pure data: sections laid out into heading rows and icon rows of a fixed
 * height, which is what the virtualiser renders, what the scroll-spy reads and what the keyboard
 * moves through. Nothing here touches the DOM, so every rule is unit-tested.
 */

/** One section of the grid: «اخیراً استفاده‌شده», «پیشنهادی», a category, or the search results. */
export interface GridSection {
    id: string;
    items: readonly string[];
}

export type GridRow =
    | { kind: "heading"; section: number }
    | { kind: "icons"; section: number; /** Flat index of the row's first cell. */ start: number; items: readonly string[] };

export interface GridCell {
    name: string;
    section: number;
    row: number;
    col: number;
}

export interface GridLayout {
    columns: number;
    rows: readonly GridRow[];
    /** Every cell, in reading order; a cell's index is its id (an icon in two sections is two cells). */
    cells: readonly GridCell[];
    /** Top of each row, in px. */
    offsets: readonly number[];
    /** Height of each row, in px. */
    heights: readonly number[];
    /** The heading row of each section. */
    sectionRows: readonly number[];
    totalHeight: number;
}

export interface GridMetrics {
    columns: number;
    headingHeight: number;
    rowHeight: number;
}

export function buildGridLayout(
    sections: readonly GridSection[],
    { columns, headingHeight, rowHeight }: GridMetrics,
): GridLayout {
    const rows: GridRow[] = [];
    const cells: GridCell[] = [];
    const offsets: number[] = [];
    const heights: number[] = [];
    const sectionRows: number[] = [];
    let top = 0;
    const push = (row: GridRow, height: number) => {
        rows.push(row);
        offsets.push(top);
        heights.push(height);
        top += height;
    };
    sections.forEach((section, index) => {
        sectionRows.push(rows.length);
        push({ kind: "heading", section: index }, headingHeight);
        for (let i = 0; i < section.items.length; i += columns) {
            const items = section.items.slice(i, i + columns);
            const row = rows.length;
            const start = cells.length;
            items.forEach((name, col) => cells.push({ name, section: index, row, col }));
            push({ kind: "icons", section: index, start, items }, rowHeight);
        }
    });
    return { columns, rows, cells, offsets, heights, sectionRows, totalHeight: top };
}

/** The last row whose top is at or above `offset` (binary search over the fixed offsets). */
export function rowAtOffset(layout: GridLayout, offset: number): number {
    let low = 0;
    let high = layout.offsets.length - 1;
    if (high < 0) return -1;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if ((layout.offsets[mid] ?? 0) <= offset) low = mid;
        else high = mid - 1;
    }
    return low;
}

/** Where a tab click scrolls: the section's heading at the top, clamped to what can scroll. */
export function sectionScrollTop(layout: GridLayout, section: number, viewportHeight: number): number {
    const row = layout.sectionRows[section];
    if (row === undefined) return 0;
    const max = Math.max(0, layout.totalHeight - viewportHeight);
    return Math.min(layout.offsets[row] ?? 0, max);
}

/**
 * The scroll-spy: the section whose rows are under the top edge of the viewport. Scrolled to the
 * very end, the last section wins (a short closing section can never reach the top). A tab click
 * `pinned` to a section that cannot reach the top either keeps its tab while the scroll still sits
 * where the click put it.
 */
export function activeSection(
    layout: GridLayout,
    scrollTop: number,
    viewportHeight: number,
    pinned: { section: number; scrollTop: number } | null = null,
): number {
    if (layout.rows.length === 0) return -1;
    if (pinned && Math.abs(pinned.scrollTop - scrollTop) <= 1) return pinned.section;
    const max = layout.totalHeight - viewportHeight;
    if (max > 0 && scrollTop >= max - 1) return layout.rows[layout.rows.length - 1]!.section;
    const row = layout.rows[rowAtOffset(layout, scrollTop + 0.5)];
    return row?.section ?? 0;
}

export type GridKey = "next" | "previous" | "up" | "down" | "rowStart" | "rowEnd" | "first" | "last" | "pageUp" | "pageDown";

/**
 * Maps a keydown to a grid move. Left / right follow the reading direction (in RTL, ← is the
 * next cell). Ctrl / ⌘ + Home / End go to the very first / last cell.
 */
export function gridKey(key: string, { rtl, ctrl }: { rtl: boolean; ctrl: boolean }): GridKey | null {
    switch (key) {
        case "ArrowRight":
            return rtl ? "previous" : "next";
        case "ArrowLeft":
            return rtl ? "next" : "previous";
        case "ArrowUp":
            return "up";
        case "ArrowDown":
            return "down";
        case "Home":
            return ctrl ? "first" : "rowStart";
        case "End":
            return ctrl ? "last" : "rowEnd";
        case "PageUp":
            return "pageUp";
        case "PageDown":
            return "pageDown";
        default:
            return null;
    }
}

/** The icon row `steps` icon rows away from `row` (negative = up), skipping headings; `null` past an edge. */
function iconRowAway(layout: GridLayout, row: number, steps: number): number | null {
    const direction = Math.sign(steps);
    let remaining = Math.abs(steps);
    let found: number | null = null;
    for (let i = row + direction; i >= 0 && i < layout.rows.length; i += direction) {
        if (layout.rows[i]!.kind !== "icons") continue;
        found = i;
        remaining -= 1;
        if (remaining === 0) break;
    }
    return found;
}

/**
 * The cell a move lands on, from cell `index` (or from nothing: -1, where any move enters at the
 * first cell). Up / down keep the column, clamped to a shorter row; page moves go `pageRows` icon
 * rows and stop at the edge. `null` when the move leaves the grid (↑ on the first row hands focus
 * back to the search field).
 */
export function moveInGrid(layout: GridLayout, index: number, move: GridKey, pageRows = 5): number | null {
    const count = layout.cells.length;
    if (count === 0) return null;
    if (index < 0 || index >= count) return move === "up" ? null : 0;
    const cell = layout.cells[index]!;
    const cellAt = (row: number, col: number) => {
        const target = layout.rows[row];
        if (target?.kind !== "icons") return null;
        return target.start + Math.min(col, target.items.length - 1);
    };
    switch (move) {
        case "next":
            return Math.min(index + 1, count - 1);
        case "previous":
            return Math.max(index - 1, 0);
        case "rowStart":
            return index - cell.col;
        case "rowEnd": {
            const row = layout.rows[cell.row];
            return row?.kind === "icons" ? row.start + row.items.length - 1 : index;
        }
        case "first":
            return 0;
        case "last":
            return count - 1;
        case "up": {
            const row = iconRowAway(layout, cell.row, -1);
            return row === null ? null : cellAt(row, cell.col);
        }
        case "down": {
            const row = iconRowAway(layout, cell.row, 1);
            return row === null ? index : cellAt(row, cell.col);
        }
        case "pageUp": {
            const row = iconRowAway(layout, cell.row, -pageRows);
            return row === null ? index : cellAt(row, cell.col);
        }
        case "pageDown": {
            const row = iconRowAway(layout, cell.row, pageRows);
            return row === null ? index : cellAt(row, cell.col);
        }
    }
}

/** The first cell showing `name` (the current pick's cell to start keyboard navigation on), or -1. */
export function cellOf(layout: GridLayout, name: string | null, fromSection = 0): number {
    if (name === null) return -1;
    return layout.cells.findIndex((cell) => cell.section >= fromSection && cell.name === name);
}

/** The tab a tablist key moves to (RTL-aware, wrapping), or `null` for a key it ignores. */
export function moveTab(current: number, count: number, key: string, rtl: boolean): number | null {
    if (count === 0) return null;
    switch (key) {
        case "ArrowRight":
            return (current + (rtl ? -1 : 1) + count) % count;
        case "ArrowLeft":
            return (current + (rtl ? 1 : -1) + count) % count;
        case "Home":
            return 0;
        case "End":
            return count - 1;
        default:
            return null;
    }
}
