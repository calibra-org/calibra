import { type Box, spanOf } from "./geometry";

/**
 * Zone flow geometry (pure): where a section would land, and which way "one step" goes, read from
 * the boxes the page actually rendered, never assumed. A zone may stack its sections (the home's
 * `main`), lay them side by side, or wrap them into rows (the footer on desktop: link columns
 * beside social, about beside the seals); the same zone can do one on a phone and the other on a
 * desktop. So the layout is detected from geometry per render, not declared in the manifest:
 *
 * - sections are grouped into **rows** in document order: a section starts a new row once it
 *   begins below the current row's band (a stacked zone is one section per row);
 * - a drop inside a row with several sections follows the pointer along the inline axis
 *   (right-to-left in `rtl`: "next" is to the left); anywhere else it follows the pointer down;
 * - the seam a drop or an insert would take is a vertical line between two neighbours of one row,
 *   else a horizontal line between rows.
 *
 * Index space: `boxes` is a zone's sections in document order (`null` for one the page did not
 * render), exactly the move / insert command's index space.
 */

/** Where something would be inserted: a line across the zone (`y`), or between two row neighbours (`x`). */
export type Seam = { axis: "y"; y: number; left: number; width: number } | { axis: "x"; x: number; top: number; height: number };

/** One row of rendered sections: their indexes (document order) and the row's vertical band. */
export interface FlowRow {
    indexes: number[];
    top: number;
    bottom: number;
}

/** Physical directions of the toolbar's move arrows and the Alt+arrow keys. */
export type Step = "up" | "down" | "left" | "right";

const bottomOf = (box: Box) => box.top + box.height;
const rightOf = (box: Box) => box.left + box.width;
const middleX = (box: Box) => box.left + box.width / 2;

/** Groups the rendered sections into rows, in document order. */
export function flowRows(boxes: readonly (Box | null)[]): FlowRow[] {
    const rows: FlowRow[] = [];
    boxes.forEach((box, index) => {
        if (!box) return;
        const row = rows.at(-1);
        /** A section belongs to the current row while it starts above the band's lower half. */
        const joins = row && box.top < row.bottom - Math.min(box.height, row.bottom - row.top) / 2;
        if (row && joins) {
            row.indexes.push(index);
            row.top = Math.min(row.top, box.top);
            row.bottom = Math.max(row.bottom, bottomOf(box));
        } else rows.push({ indexes: [index], top: box.top, bottom: bottomOf(box) });
    });
    return rows;
}

/** Whether any row holds more than one section (the zone lays sections side by side somewhere). */
export function flowsInline(boxes: readonly (Box | null)[]): boolean {
    return flowRows(boxes).some((row) => row.indexes.length > 1);
}

function rowOf(rows: readonly FlowRow[], index: number): FlowRow | undefined {
    return rows.find((row) => row.indexes.includes(index));
}

function rendered(boxes: readonly (Box | null)[], from: number, step: -1 | 1): number | null {
    for (let i = from; i >= 0 && i < boxes.length; i += step) if (boxes[i]) return i;
    return null;
}

/**
 * The seam a section inserted at `index` would take. Between two neighbours of one row it is the
 * vertical line in the middle of their gap; otherwise the horizontal line between their rows (or a
 * zone end's edge), as wide as the zone.
 */
export function flowSeam(boxes: readonly (Box | null)[], index: number, rtl: boolean): Seam | null {
    const rows = flowRows(boxes);
    const span = spanOf(boxes);
    if (!span) return null;
    const before = rendered(boxes, index - 1, -1);
    const after = rendered(boxes, index, 1);
    const previous = before === null ? undefined : rowOf(rows, before);
    const next = after === null ? undefined : rowOf(rows, after);
    if (before !== null && after !== null && previous && previous === next) {
        const a = boxes[before]!;
        const b = boxes[after]!;
        const x = rtl ? (rightOf(b) + a.left) / 2 : (rightOf(a) + b.left) / 2;
        const top = Math.min(a.top, b.top);
        return { axis: "x", x, top, height: Math.max(bottomOf(a), bottomOf(b)) - top };
    }
    let y: number;
    if (previous && next) y = (previous.bottom + next.top) / 2;
    else if (previous) y = previous.bottom;
    else y = next!.top;
    return { axis: "y", y, left: span.left, width: span.width };
}

/**
 * Where a dragged section lands with the pointer at frame-document `point` (`boxes` WITHOUT the
 * dragged section). Above a row: before it. Inside a row of several sections: before the first one
 * whose inline middle is past the pointer (to its left in `rtl`), else after the row. Inside a
 * one-section row: before it in its upper half, after it in its lower half (the stacked case), or,
 * when `inline` (the zone lays its sections side by side: pass `flowsInline` of the zone WITH the
 * dragged section), by its inline halves too.
 */
export function flowDrop(
    boxes: readonly (Box | null)[],
    point: { x: number; y: number },
    rtl: boolean,
    options: { inline?: boolean } = {},
): { index: number; seam: Seam | null } {
    const rows = flowRows(boxes);
    let index = boxes.length;
    for (const row of rows) {
        const first = row.indexes[0]!;
        const last = row.indexes.at(-1)!;
        if (point.y < row.top) {
            index = first;
            break;
        }
        if (point.y > row.bottom) continue;
        if (row.indexes.length === 1) {
            const box = boxes[first]!;
            /**
             * A lone section. In a zone that lays sections side by side (`inline`: the drag left a
             * gap beside it) its inline halves decide, like any row; beside it (outside its box)
             * likewise. Otherwise (a stack) its upper / lower half decides.
             */
            const pastEnd = rtl ? point.x < box.left : point.x > rightOf(box);
            const beforeStart = rtl ? point.x > rightOf(box) : point.x < box.left;
            if (pastEnd || beforeStart || options.inline) {
                const after = pastEnd || (!beforeStart && (rtl ? point.x < middleX(box) : point.x > middleX(box)));
                /** The line stands at that side of the section: the dragged one would sit beside it. */
                const atRight = after !== rtl;
                const x = atRight ? rightOf(box) + 6 : box.left - 6;
                return {
                    index: after ? last + 1 : first,
                    seam: { axis: "x", x, top: box.top, height: box.height },
                };
            }
            index = point.y <= box.top + box.height / 2 ? first : last + 1;
            break;
        }
        const ahead = row.indexes.find((i) => (rtl ? point.x > middleX(boxes[i]!) : point.x < middleX(boxes[i]!)));
        index = ahead ?? last + 1;
        break;
    }
    return { index, seam: flowSeam(boxes, index, rtl) };
}

/**
 * Which way "one step back" and "one step forward" go for the section at `index` (`boxes`
 * including it): sideways to a neighbour in its own row (towards the inline start for back:
 * right in `rtl`), else up / down to the previous / next row.
 */
export function moveSteps(boxes: readonly (Box | null)[], index: number, rtl: boolean): { previous: Step; next: Step } {
    const rows = flowRows(boxes);
    const own = rowOf(rows, index);
    const before = rendered(boxes, index - 1, -1);
    const after = rendered(boxes, index + 1, 1);
    const sameRow = (other: number | null) => other !== null && own !== undefined && own.indexes.includes(other);
    return {
        previous: sameRow(before) ? (rtl ? "right" : "left") : "up",
        next: sameRow(after) ? (rtl ? "left" : "right") : "down",
    };
}

/**
 * The move an arrow key means for the section at `index`: up / down are always back / forward
 * (the outline's order), left / right only where the section has a neighbour in its row that way.
 */
export function stepForArrow(boxes: readonly (Box | null)[], index: number, rtl: boolean, arrow: Step): -1 | 1 | null {
    if (arrow === "up") return -1;
    if (arrow === "down") return 1;
    const steps = moveSteps(boxes, index, rtl);
    if (steps.previous === arrow) return -1;
    if (steps.next === arrow) return 1;
    return null;
}
