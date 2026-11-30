import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { slotRange, trimSrcSet } from "#/lib/image-srcset";

/** The app's configured widths (`imageSizes` + `deviceSizes`), as Next lists them with `sizes`. */
const WIDTHS = [48, 64, 96, 128, 160, 256, 384, 640, 828, 1080, 1280, 1920, 2048];
const srcSet = WIDTHS.map((w) => `/_next/image?url=%2Fp.webp&w=${w}&q=90 ${w}w`).join(", ");
const widthsOf = (value: string | undefined) => value!.split(", ").map((entry) => Number(/(\d+)w$/.exec(entry)![1]));

describe("slotRange", () => {
    it("reads fixed slots", () => {
        assert.deepEqual(slotRange("64px"), { min: 64, max: 64 });
        assert.deepEqual(slotRange("(min-width: 1024px) 168px, 152px"), { min: 152, max: 168 });
    });

    it("evaluates vw slots over the viewport band each condition leaves", () => {
        const range = slotRange("(min-width: 1280px) 22vw, (min-width: 1024px) 28vw, (min-width: 768px) 45vw, 50vw");
        assert.equal(range!.min, 160);
        assert.equal(Math.round(range!.max), 461);
    });

    it("gives up on what it does not model", () => {
        assert.equal(slotRange("(min-width: 1344px) 1296px, calc(100% - 3rem)"), null);
        assert.equal(slotRange("(max-width: 600px) 100vw, 50vw"), null);
    });
});

describe("slotRange with calc() and a narrowed viewport", () => {
    it("reads vw minus px, and only the band an art-directed source covers", () => {
        assert.deepEqual(slotRange("calc(100vw - 32px)", { min: 320, max: 767 }), { min: 288, max: 735 });
        assert.deepEqual(slotRange("(min-width: 1344px) 1296px, calc(100vw - 48px)", { min: 768, max: 1920 }), {
            min: 720,
            max: 1296,
        });
    });
});

describe("trimSrcSet", () => {
    it("keeps only the widths a thumbnail can use (1x → 2x)", () => {
        assert.deepEqual(widthsOf(trimSrcSet(srcSet, "64px")), [64, 96, 128]);
        assert.deepEqual(widthsOf(trimSrcSet(srcSet, "(min-width: 1024px) 168px, 152px")), [160, 256, 384]);
    });

    it("keeps the band a fluid card spans across phone → desktop", () => {
        assert.deepEqual(
            widthsOf(trimSrcSet(srcSet, "(min-width: 1280px) 22vw, (min-width: 1024px) 28vw, (min-width: 768px) 45vw, 50vw")),
            [160, 256, 384, 640, 828, 1080],
        );
    });

    it("always covers the slot at the device ratio it allows", () => {
        for (const [sizes, dpr] of [
            ["112px", 2],
            ["44px", 2],
            ["(min-width: 1024px) 240px, 120px", 3],
        ] as const) {
            const widths = widthsOf(trimSrcSet(srcSet, sizes, dpr));
            const slot = slotRange(sizes)!;
            assert.ok(widths[0]! >= slot.min, `${sizes}: 1x covered`);
            assert.ok(widths.at(-1)! >= Math.min(slot.max * dpr, 2048), `${sizes}: ${dpr}x covered`);
        }
    });

    it("falls back to the largest width when nothing is big enough", () => {
        assert.deepEqual(widthsOf(trimSrcSet(srcSet, "1800px")), [1920, 2048]);
    });

    it("leaves what it cannot reason about untouched", () => {
        assert.equal(trimSrcSet(srcSet, "calc(50% - 1rem)"), srcSet);
        assert.equal(trimSrcSet(undefined, "64px"), undefined);
        assert.equal(trimSrcSet("/a.webp 1x, /a@2x.webp 2x", "64px"), "/a.webp 1x, /a@2x.webp 2x");
    });
});
