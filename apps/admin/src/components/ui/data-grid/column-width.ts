/**
 * Column-width helpers: keyboard resizing on a header's separator, and measuring a column's
 * content for "fit to content". Kept apart from the render code so the arithmetic is unit-tested.
 */

export const RESIZE_STEP = 8;
export const RESIZE_STEP_LARGE = 40;

export interface WidthBounds {
    min: number;
    max: number;
}

export function clampWidth(width: number, bounds: WidthBounds): number {
    return Math.round(Math.min(bounds.max, Math.max(bounds.min, width)));
}

export type KeyboardResize = { kind: "set"; width: number } | { kind: "fit" } | { kind: "reset" } | null;

/**
 * What a key on a focused column separator does. Arrows are physical: the separator sits on the
 * column's inline-end edge, so under LTR → widens and under RTL ← widens. Shift takes bigger
 * steps; Enter fits the content; Home restores the declared width. `null` = not a resize key.
 */
export function resolveKeyboardResize(
    width: number,
    key: string,
    shiftKey: boolean,
    rtl: boolean,
    bounds: WidthBounds,
): KeyboardResize {
    const step = shiftKey ? RESIZE_STEP_LARGE : RESIZE_STEP;
    if (key === "ArrowRight") return { kind: "set", width: clampWidth(width + (rtl ? -step : step), bounds) };
    if (key === "ArrowLeft") return { kind: "set", width: clampWidth(width + (rtl ? step : -step), bounds) };
    if (key === "Enter") return { kind: "fit" };
    if (key === "Home") return { kind: "reset" };
    return null;
}

/**
 * The natural (unwrapped, untruncated) width of a column: every header and body cell carrying
 * `data-col="<id>"` is cloned into an off-screen probe with truncation lifted, and the widest
 * clone plus the cell's own inline padding wins. Measuring clones leaves the live table untouched,
 * so the fit costs no layout shift until the new width is committed.
 */
export function measureColumnContent(root: HTMLElement, id: string): number {
    const probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText =
        "position:absolute;visibility:hidden;pointer-events:none;top:0;inset-inline-start:-99999px;white-space:nowrap;width:max-content";
    root.append(probe);
    let widest = 0;
    try {
        for (const cell of root.querySelectorAll<HTMLElement>(`[data-col="${CSS.escape(id)}"]`)) {
            const style = getComputedStyle(cell);
            const padding = Number.parseFloat(style.paddingInlineStart) + Number.parseFloat(style.paddingInlineEnd);
            const copy = document.createElement("div");
            copy.style.cssText = "display:flex;width:max-content;white-space:nowrap";
            for (const child of cell.childNodes) copy.append(child.cloneNode(true));
            for (const node of copy.querySelectorAll<HTMLElement>("*")) {
                node.style.maxWidth = "none";
                node.style.overflow = "visible";
                node.style.textOverflow = "clip";
                node.style.flexShrink = "0";
            }
            probe.replaceChildren(copy);
            widest = Math.max(widest, copy.getBoundingClientRect().width + (Number.isFinite(padding) ? padding : 0));
        }
    } finally {
        probe.remove();
    }
    return Math.ceil(widest);
}
