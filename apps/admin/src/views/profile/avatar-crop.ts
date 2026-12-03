/**
 * Pure geometry + validation for the profile photo crop step. The crop viewport is a square of
 * `viewport` CSS pixels; the image is drawn at `scale` (CSS px per source px) with its top-left
 * corner at `offset` inside the viewport (always ≤ 0, so the image covers the square). Saving draws
 * the covered source square onto a canvas, so only what the owner chose is uploaded.
 */

/** Types the API accepts (it re-checks by the decoded bytes). */
export const AVATAR_ACCEPT = ["image/jpeg", "image/png", "image/webp"] as const;

/**
 * Largest source file the crop step opens. The upload itself is the cropped
 * {@link AVATAR_OUTPUT_PX}px square (well under the API's 5 MB cap), so a large camera photo is
 * fine; this only keeps the browser from decoding something absurd.
 */
export const AVATAR_SOURCE_MAX_BYTES = 20 * 1024 * 1024;

/** Edge of the square the cropped photo is encoded at (2x the API's largest 256px rendition). */
export const AVATAR_OUTPUT_PX = 512;

/** Zoom range: 1 = the image just covers the square. */
export const AVATAR_MIN_ZOOM = 1;
export const AVATAR_MAX_ZOOM = 3;

export interface Point {
    x: number;
    y: number;
}

export interface ImageSize {
    width: number;
    height: number;
}

/** Why a picked file cannot be used, or `null` when it can. */
export function avatarFileProblem(file: { type: string; size: number }): "type" | "size" | null {
    if (!(AVATAR_ACCEPT as readonly string[]).includes(file.type)) return "type";
    if (file.size > AVATAR_SOURCE_MAX_BYTES) return "size";
    return null;
}

/** CSS px per source px at `zoom` (1 = the shorter edge fills the viewport). */
export function scaleFor(image: ImageSize, viewport: number, zoom: number): number {
    return (viewport / Math.min(image.width, image.height)) * zoom;
}

/** Keep the image covering the viewport: the offset can only pull it up / left by its overflow. */
export function clampOffset(offset: Point, image: ImageSize, scale: number, viewport: number): Point {
    const minX = viewport - image.width * scale;
    const minY = viewport - image.height * scale;
    return { x: Math.min(0, Math.max(minX, offset.x)), y: Math.min(0, Math.max(minY, offset.y)) };
}

/** The offset that centres the image in the viewport at `scale`. */
export function centredOffset(image: ImageSize, scale: number, viewport: number): Point {
    return { x: (viewport - image.width * scale) / 2, y: (viewport - image.height * scale) / 2 };
}

/**
 * The offset after changing the scale from `from` to `to`, keeping the source point under `anchor`
 * fixed (the viewport's centre by default; the cursor or the pinch midpoint when given), clamped to
 * cover — so zooming never drifts away from what the owner is pointing at.
 */
export function zoomOffset(
    offset: Point,
    image: ImageSize,
    from: number,
    to: number,
    viewport: number,
    anchor: Point = { x: viewport / 2, y: viewport / 2 },
): Point {
    const sourceX = (anchor.x - offset.x) / from;
    const sourceY = (anchor.y - offset.y) / from;
    return clampOffset({ x: anchor.x - sourceX * to, y: anchor.y - sourceY * to }, image, to, viewport);
}

/** The zoom after a wheel / trackpad-pinch step: exponential, so every notch feels the same size. */
export function wheelZoom(zoom: number, deltaY: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, zoom * Math.exp(-deltaY * 0.002)));
}

/** The source-pixel square the viewport shows: draw `(sx, sy, size, size)` onto the output canvas. */
export function cropRect(offset: Point, scale: number, viewport: number): { sx: number; sy: number; size: number } {
    return { sx: Math.max(0, -offset.x / scale), sy: Math.max(0, -offset.y / scale), size: viewport / scale };
}
