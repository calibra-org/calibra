import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { contrastRatio, parseSwatchColor, relativeLuminance, swatchInk } from "#/templates/bazaar/lib/swatch";

describe("swatch ink", () => {
    it("parses hex and rgb forms, rejects names", () => {
        assert.deepEqual(parseSwatchColor("#fff"), [255, 255, 255]);
        assert.deepEqual(parseSwatchColor("#00ff0080"), [0, 255, 0]);
        assert.deepEqual(parseSwatchColor(" RGB(10, 20, 300) "), [10, 20, 255]);
        assert.equal(parseSwatchColor("navy"), null);
    });

    it("computes WCAG luminance and contrast", () => {
        assert.equal(relativeLuminance([255, 255, 255]), 1);
        assert.equal(relativeLuminance([0, 0, 0]), 0);
        assert.equal(Math.round(contrastRatio(1, 0) * 10) / 10, 21);
    });

    it("puts white ink on dark colours and dark ink on light ones", () => {
        assert.equal(swatchInk("#000000").ink, "#ffffff");
        assert.equal(swatchInk("#800080").ink, "#ffffff");
        assert.equal(swatchInk("#ffffff").ink, "#111418");
        assert.equal(swatchInk("#b3e5fc").ink, "#111418");
        assert.equal(swatchInk("#000000").halo, null);
        assert.equal(swatchInk("#ffffff").halo, null);
    });

    it("adds an opposite halo on mid tones and unknown colours", () => {
        const mid = swatchInk("#777777");
        assert.notEqual(mid.halo, null);
        assert.notEqual(mid.halo, mid.ink);
        assert.deepEqual(swatchInk("navy"), { ink: "#111418", halo: "#ffffff" });
        assert.deepEqual(swatchInk(null), { ink: "#111418", halo: "#ffffff" });
    });
});
