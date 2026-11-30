/**
 * Menu-aim geometry for the desktop mega menu (pure, unit-tested). A shopper who hovers a root
 * category and then moves the pointer diagonally toward its sub-category panel crosses the
 * neighbouring roots on the way; switching to each of them would yank the panel away. The classic
 * fix (Amazon's "menu aim"): while the pointer travels inside the triangle formed by where it was a
 * moment ago and the panel's near edge, it is aiming at the panel, so the switch waits.
 */

export interface Point {
    x: number;
    y: number;
}

export interface Box {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

/** The panel's edge that faces the root rail: a vertical segment at `x` from `top` to `bottom`. */
export interface AimEdge {
    x: number;
    top: number;
    bottom: number;
}

/** How far (px) the aim triangle reaches above and below the panel edge, forgiving a sloppy wrist. */
export const AIM_TOLERANCE = 64;

/**
 * Whether `p` lies inside triangle `a b c` (edges included). Sign of the three cross products: all
 * non-negative or all non-positive means inside, whatever the winding.
 */
export function pointInTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
    const cross = (u: Point, v: Point, w: Point) => (u.x - w.x) * (v.y - w.y) - (v.x - w.x) * (u.y - w.y);
    const d1 = cross(p, a, b);
    const d2 = cross(p, b, c);
    const d3 = cross(p, c, a);
    const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNegative && hasPositive);
}

/**
 * The panel edge that faces the rail, widened by `tolerance` above and below. Direction-agnostic:
 * in RTL the panel sits left of the rail (its right edge faces it), in LTR right of it.
 */
export function aimEdge(panel: Box, rail: Pick<Box, "left" | "right">, tolerance = AIM_TOLERANCE): AimEdge {
    const railCenter = (rail.left + rail.right) / 2;
    const panelCenter = (panel.left + panel.right) / 2;
    return {
        x: panelCenter < railCenter ? panel.right : panel.left,
        top: panel.top - tolerance,
        bottom: panel.bottom + tolerance,
    };
}

/**
 * Whether the pointer's move from `from` (a moment ago) to `to` (now) heads into the panel: `to`
 * must lie inside the triangle `from → edge top → edge bottom` and have got closer to the edge.
 * A purely vertical slide along the rail, or a move away from the panel, is not aiming.
 */
export function isAimingAt(from: Point, to: Point, edge: AimEdge): boolean {
    const before = Math.abs(edge.x - from.x);
    const after = Math.abs(edge.x - to.x);
    if (after >= before) return false;
    return pointInTriangle(to, from, { x: edge.x, y: edge.top }, { x: edge.x, y: edge.bottom });
}

/**
 * The index a rail key moves focus to (`ArrowDown`/`ArrowUp` wrap, `Home`/`End` jump), or `null`
 * for keys the rail does not handle.
 */
export function railKeyTarget(key: string, index: number, count: number): number | null {
    if (count <= 0) return null;
    switch (key) {
        case "ArrowDown":
            return (index + 1) % count;
        case "ArrowUp":
            return (index - 1 + count) % count;
        case "Home":
            return 0;
        case "End":
            return count - 1;
        default:
            return null;
    }
}

/** The horizontal arrow key that points from the rail toward the panel (the panel sits inline-end). */
export function towardPanelKey(direction: "rtl" | "ltr"): "ArrowLeft" | "ArrowRight" {
    return direction === "rtl" ? "ArrowLeft" : "ArrowRight";
}
