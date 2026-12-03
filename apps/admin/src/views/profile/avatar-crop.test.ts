import { describe, expect, it } from "vitest";

import {
    AVATAR_SOURCE_MAX_BYTES,
    avatarFileProblem,
    centredOffset,
    clampOffset,
    cropRect,
    scaleFor,
    wheelZoom,
    zoomOffset,
} from "./avatar-crop";

const LANDSCAPE = { width: 1000, height: 500 };
const VIEWPORT = 250;

describe("avatarFileProblem", () => {
    it.each([
        ["image/jpeg", 1000, null],
        ["image/png", 1000, null],
        ["image/webp", AVATAR_SOURCE_MAX_BYTES, null],
        ["image/gif", 1000, "type"],
        ["image/svg+xml", 1000, "type"],
        ["", 1000, "type"],
        ["image/png", AVATAR_SOURCE_MAX_BYTES + 1, "size"],
    ])("%s of %i bytes → %s", (type, size, expected) => {
        expect(avatarFileProblem({ type, size })).toBe(expected);
    });
});

describe("crop geometry", () => {
    it("at zoom 1 the shorter edge fills the square and the image is centred", () => {
        const scale = scaleFor(LANDSCAPE, VIEWPORT, 1);
        expect(scale).toBe(0.5);
        expect(centredOffset(LANDSCAPE, scale, VIEWPORT)).toEqual({ x: -125, y: 0 });
        expect(cropRect({ x: -125, y: 0 }, scale, VIEWPORT)).toEqual({ sx: 250, sy: 0, size: 500 });
    });

    it("never lets the image uncover the square", () => {
        const scale = scaleFor(LANDSCAPE, VIEWPORT, 1);
        expect(clampOffset({ x: 40, y: 30 }, LANDSCAPE, scale, VIEWPORT)).toEqual({ x: 0, y: 0 });
        expect(clampOffset({ x: -900, y: -30 }, LANDSCAPE, scale, VIEWPORT)).toEqual({ x: -250, y: 0 });
    });

    it("zooming keeps the point under the centre fixed", () => {
        const from = scaleFor(LANDSCAPE, VIEWPORT, 1);
        const to = scaleFor(LANDSCAPE, VIEWPORT, 2);
        const start = centredOffset(LANDSCAPE, from, VIEWPORT);
        const next = zoomOffset(start, LANDSCAPE, from, to, VIEWPORT);
        const before = cropRect(start, from, VIEWPORT);
        const after = cropRect(next, to, VIEWPORT);
        expect(after.size).toBe(before.size / 2);
        expect(after.sx + after.size / 2).toBeCloseTo(before.sx + before.size / 2);
        expect(after.sy + after.size / 2).toBeCloseTo(before.sy + before.size / 2);
    });

    it("zooming out from a corner re-clamps to cover", () => {
        const big = scaleFor(LANDSCAPE, VIEWPORT, 3);
        const small = scaleFor(LANDSCAPE, VIEWPORT, 1);
        const corner = clampOffset({ x: -10_000, y: -10_000 }, LANDSCAPE, big, VIEWPORT);
        expect(zoomOffset(corner, LANDSCAPE, big, small, VIEWPORT)).toEqual({ x: -250, y: 0 });
    });
});

describe("anchored zoom", () => {
    it("keeps the source point under the cursor fixed", () => {
        const image = { width: 1000, height: 1000 };
        const from = 0.256;
        const to = 0.512;
        const start = { x: 0, y: 0 };
        const anchor = { x: 64, y: 200 };
        const next = zoomOffset(start, image, from, to, 256, anchor);
        expect((anchor.x - next.x) / to).toBeCloseTo((anchor.x - start.x) / from);
        expect((anchor.y - next.y) / to).toBeCloseTo((anchor.y - start.y) / from);
    });

    it("wheel zoom is exponential and bounded", () => {
        expect(wheelZoom(1, -100, 1, 3)).toBeGreaterThan(1);
        expect(wheelZoom(1, 100, 1, 3)).toBe(1);
        expect(wheelZoom(2.9, -10_000, 1, 3)).toBe(3);
        expect(wheelZoom(2, -100, 1, 3) / 2).toBeCloseTo(wheelZoom(1.5, -100, 1, 3) / 1.5);
    });
});
