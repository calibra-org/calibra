/**
 * Canvas geometry (pure). The frame reports section boxes in its own document coordinates; the
 * shell draws its chrome in an overlay on top of the iframe, which may be scaled down (a desktop
 * preview narrower than the template's desktop step) and scrolled. Everything here maps between
 * the two and decides where a drag would drop.
 */

export interface Box {
    top: number;
    left: number;
    width: number;
    height: number;
}

/** How the frame sits under the overlay: its scroll offset and the CSS scale of the iframe. */
export interface Viewport {
    scrollX: number;
    scrollY: number;
    scale: number;
}

/** A frame-document box → overlay pixels. */
export function toOverlay(box: Box, viewport: Viewport): Box {
    return {
        top: (box.top - viewport.scrollY) * viewport.scale,
        left: (box.left - viewport.scrollX) * viewport.scale,
        width: box.width * viewport.scale,
        height: box.height * viewport.scale,
    };
}

/** An overlay y (pixels from the overlay's top) → frame-document y. */
export function toFrameY(overlayY: number, viewport: Viewport): number {
    return overlayY / viewport.scale + viewport.scrollY;
}

/**
 * The y of the seam where a section inserted at `index` would go, among a zone's sections in
 * document order (`null` for one the frame did not render: hidden everywhere, or skipped). Between
 * two rendered neighbours it is the middle of their gap; at an end, that end's edge.
 */
export function seamAt(boxes: readonly (Box | null)[], index: number): number | null {
    let previous: Box | null = null;
    for (let i = index - 1; i >= 0; i -= 1) {
        if (boxes[i]) {
            previous = boxes[i]!;
            break;
        }
    }
    let next: Box | null = null;
    for (let i = index; i < boxes.length; i += 1) {
        if (boxes[i]) {
            next = boxes[i]!;
            break;
        }
    }
    if (previous && next) return (previous.top + previous.height + next.top) / 2;
    if (previous) return previous.top + previous.height;
    if (next) return next.top;
    return null;
}

/**
 * Where a dragged section lands when the pointer is at frame-document `y`: `boxes` is the zone in
 * document order WITHOUT the dragged section (the move command's index space). The index is the
 * first rendered section whose middle is below the pointer (or the end); `y` is the seam to draw.
 */
export function dropTarget(boxes: readonly (Box | null)[], y: number): { index: number; y: number | null } {
    let index = boxes.length;
    for (let i = 0; i < boxes.length; i += 1) {
        const box = boxes[i];
        if (box && box.top + box.height / 2 >= y) {
            index = i;
            break;
        }
    }
    return { index, y: seamAt(boxes, index) };
}

/** The horizontal extent of a zone (the union of its sections), for the insertion line. */
export function spanOf(boxes: readonly (Box | null)[]): { left: number; width: number } | null {
    const present = boxes.filter((box): box is Box => box !== null);
    if (present.length === 0) return null;
    const left = Math.min(...present.map((box) => box.left));
    const right = Math.max(...present.map((box) => box.left + box.width));
    return { left, width: right - left };
}

/**
 * How far to scroll the frame per animation frame while dragging near its top or bottom edge:
 * nothing in the middle, up to `max` px right at an edge (eased, so it starts gently).
 */
export function autoScrollStep(y: number, height: number, edge = 72, max = 22): number {
    if (height <= 0) return 0;
    if (y < edge) return -Math.round(max * ((edge - Math.max(y, 0)) / edge) ** 2);
    if (y > height - edge) return Math.round(max * ((Math.min(y, height) - (height - edge)) / edge) ** 2);
    return 0;
}

/**
 * Where the floating toolbar goes for a selected section (overlay pixels): above the section when
 * there is room, otherwise pinned inside its top while the section is on screen, and `null` once
 * the section has scrolled away entirely.
 */
export function toolbarTop(box: Box, toolbarHeight: number, viewportHeight: number, gap = 8): number | null {
    const bottom = box.top + box.height;
    if (bottom < gap || box.top > viewportHeight - gap) return null;
    const above = box.top - toolbarHeight - gap;
    if (above >= gap) return above;
    const pinned = Math.max(gap, box.top + gap);
    return Math.min(pinned, Math.max(gap, bottom - toolbarHeight - gap));
}

/**
 * The previewed iPhone in its own CSS pixels: the screen, the rim around it (metal + bezel), the
 * status bar above the page, the home bar strip under it, and how far the side buttons stick out.
 */
export const PHONE_DEVICE = { width: 390, height: 844, rim: 14, status: 54, home: 24, button: 3 } as const;
/** Below this the page is unreadable; a very short window then crops the phone instead. */
const PHONE_MIN_SCALE = 0.5;

/** The page's size inside the phone and the scale that fits the whole device in `available`. */
export function phonePlacement(available: { width: number; height: number }): { width: number; height: number; scale: number } {
    const { width, height, rim, status, home, button } = PHONE_DEVICE;
    const fit = Math.min(1, available.width / (width + 2 * (rim + button)), available.height / (height + 2 * rim));
    return { width, height: height - status - home, scale: Math.max(PHONE_MIN_SCALE, fit) };
}

/**
 * The iframe's size and scale for a device preview in `available` overlay pixels. A phone here
 * is the bare page of a phone-sized editor (the framed one is {@link phonePlacement}); a desktop preview is never narrower than the template's desktop step
 * (`minDesktop`, so it renders the desktop layout) and is scaled down to fit when the canvas is.
 */
export function framePlacement(
    device: "mobile" | "desktop",
    available: { width: number; height: number },
    options: { phone?: number; minDesktop?: number } = {},
): { width: number; height: number; scale: number } {
    const phone = options.phone ?? 390;
    const minDesktop = options.minDesktop ?? 1024;
    if (device === "mobile") return { width: Math.min(phone, available.width), height: available.height, scale: 1 };
    if (available.width >= minDesktop || available.width <= 0) {
        return { width: available.width, height: available.height, scale: 1 };
    }
    const scale = available.width / minDesktop;
    return { width: minDesktop, height: available.height / scale, scale };
}
