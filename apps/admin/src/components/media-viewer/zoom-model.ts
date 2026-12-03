/**
 * The media viewer's maths, kept pure so it is unit-tested without a DOM: contain-fit, zoom about a
 * point, pan clamping, wheel / pinch / double-click zoom, swipe stepping and the keyboard map.
 *
 * Coordinates: the image is drawn at its *fitted* size, centred in the stage, then transformed by
 * `translate(x, y) scale(scale)` around its centre. Points (a cursor, a pinch midpoint) are given
 * relative to the stage centre, in CSS pixels.
 */

export interface Size {
    width: number;
    height: number;
}

export interface Point {
    x: number;
    y: number;
}

export interface ZoomState {
    scale: number;
    x: number;
    y: number;
}

export const IDENTITY: ZoomState = { scale: 1, x: 0, y: 0 };

/** One +/- press or button click multiplies the scale by this. */
export const ZOOM_STEP = 1.5;
/** The zoom ceiling never drops under this, however small the photo. */
export const MIN_MAX_SCALE = 4;
/** …and never exceeds this, however large. */
export const MAX_MAX_SCALE = 12;
/** A swipe has to travel this far (CSS px) to step. */
export const SWIPE_THRESHOLD = 48;
/** Arrow keys pan a zoomed image by this many CSS px. */
export const KEY_PAN = 80;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * The image's size inside the stage: `object-contain`, never upscaled past its own pixels (a 400px
 * logo stays 400px). A missing natural size (not loaded yet) fits the stage.
 */
export function fitSize(natural: Size | null, stage: Size): Size {
    if (natural === null || natural.width <= 0 || natural.height <= 0) return stage;
    const ratio = Math.min(1, stage.width / natural.width, stage.height / natural.height);
    return { width: natural.width * ratio, height: natural.height * ratio };
}

/**
 * How far in the viewer may zoom: twice the "actual pixels" scale (so every pixel of the original
 * can be inspected up close), at least {@link MIN_MAX_SCALE}, at most {@link MAX_MAX_SCALE}.
 */
export function maxScaleFor(natural: Size | null, fitted: Size): number {
    if (natural === null || fitted.width <= 0) return MIN_MAX_SCALE;
    return clamp((natural.width / fitted.width) * 2, MIN_MAX_SCALE, MAX_MAX_SCALE);
}

/** Keeps the zoomed image covering the stage: no panning past an edge, and centred while it fits. */
export function clampPan(state: ZoomState, fitted: Size, stage: Size): ZoomState {
    const limitX = Math.max(0, (fitted.width * state.scale - stage.width) / 2);
    const limitY = Math.max(0, (fitted.height * state.scale - stage.height) / 2);
    return { scale: state.scale, x: clamp(state.x, -limitX, limitX) || 0, y: clamp(state.y, -limitY, limitY) || 0 };
}

/**
 * Zoom to `nextScale` keeping the image point under `point` fixed on screen (the cursor, the pinch
 * midpoint). The scale is clamped to `[1, max]`; back at 1 the image re-centres.
 */
export function zoomAt(state: ZoomState, nextScale: number, point: Point, fitted: Size, stage: Size, max: number): ZoomState {
    const scale = clamp(nextScale, 1, max);
    if (scale === 1) return IDENTITY;
    const ratio = scale / state.scale;
    return clampPan({ scale, x: point.x - (point.x - state.x) * ratio, y: point.y - (point.y - state.y) * ratio }, fitted, stage);
}

/** The +/- buttons and keys: one {@link ZOOM_STEP} about the stage centre. */
export function zoomStep(state: ZoomState, direction: 1 | -1, fitted: Size, stage: Size, max: number): ZoomState {
    const next = direction > 0 ? state.scale * ZOOM_STEP : state.scale / ZOOM_STEP;
    return zoomAt(state, next, { x: 0, y: 0 }, fitted, stage, max);
}

/**
 * The scale a wheel tick leads to. Exponential in the delta so a trackpad's many small deltas and
 * a mouse's few large ones feel alike; line-mode deltas (Firefox) are converted to pixels.
 */
export function wheelScale(scale: number, deltaY: number, deltaMode = 0): number {
    const pixels = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
    return scale * Math.exp(-clamp(pixels, -200, 200) * 0.0025);
}

/** Pinch: the scale grows with the distance between the two fingers. */
export function pinchScale(startScale: number, startDistance: number, distance: number): number {
    if (startDistance <= 0) return startScale;
    return startScale * (distance / startDistance);
}

/**
 * Double-click / double-tap: zoomed in → back to fit; at fit → into "actual pixels" (at least 2×,
 * at most the ceiling) about the clicked point.
 */
export function toggleZoom(
    state: ZoomState,
    point: Point,
    natural: Size | null,
    fitted: Size,
    stage: Size,
    max: number,
): ZoomState {
    if (state.scale > 1) return IDENTITY;
    const actual = natural === null || fitted.width <= 0 ? 2 : natural.width / fitted.width;
    return zoomAt(state, clamp(Math.max(2, actual), 1, max), point, fitted, stage, max);
}

/** Drag-to-pan while zoomed. */
export function panBy(state: ZoomState, dx: number, dy: number, fitted: Size, stage: Size): ZoomState {
    if (state.scale <= 1) return state;
    return clampPan({ scale: state.scale, x: state.x + dx, y: state.y + dy }, fitted, stage);
}

/**
 * A horizontal swipe at fit steps through the images. Left-to-right reading: swiping left (dx < 0)
 * brings the next image; right-to-left reading mirrors it, since the next image sits to the left.
 * A mostly-vertical gesture or a short one is not a swipe.
 */
export function swipeStep(dx: number, dy: number, rtl: boolean): -1 | 1 | null {
    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
    const towardsNext = rtl ? dx > 0 : dx < 0;
    return towardsNext ? 1 : -1;
}

export type ViewerKeyAction =
    | { type: "step"; delta: -1 | 1 }
    | { type: "first" }
    | { type: "last" }
    | { type: "zoom"; direction: -1 | 1 }
    | { type: "reset" }
    | { type: "pan"; dx: number; dy: number };

/**
 * The viewer's keyboard map (Esc is the dialog's own). ← / → step at fit and follow the reading
 * direction (→ is "previous" in Persian); zoomed in, the arrows pan instead. + / = and − zoom, 0
 * resets, Home / End jump to the first / last image.
 */
export function viewerKeyAction(key: string, { rtl, zoomed }: { rtl: boolean; zoomed: boolean }): ViewerKeyAction | null {
    switch (key) {
        case "+":
        case "=":
            return { type: "zoom", direction: 1 };
        case "-":
        case "_":
            return { type: "zoom", direction: -1 };
        case "0":
            return { type: "reset" };
        case "Home":
            return { type: "first" };
        case "End":
            return { type: "last" };
        case "ArrowUp":
            return zoomed ? { type: "pan", dx: 0, dy: KEY_PAN } : null;
        case "ArrowDown":
            return zoomed ? { type: "pan", dx: 0, dy: -KEY_PAN } : null;
        case "ArrowLeft":
            if (zoomed) return { type: "pan", dx: KEY_PAN, dy: 0 };
            return { type: "step", delta: rtl ? 1 : -1 };
        case "ArrowRight":
            if (zoomed) return { type: "pan", dx: -KEY_PAN, dy: 0 };
            return { type: "step", delta: rtl ? -1 : 1 };
        default:
            return null;
    }
}

/** The zero-based neighbour index for a step, clamped (no wrap-around: the counter would jump). */
export function stepIndex(index: number, delta: number, count: number): number {
    if (count <= 0) return 0;
    return clamp(index + delta, 0, count - 1);
}
