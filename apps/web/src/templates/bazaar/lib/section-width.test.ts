import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { bannerSizes, FULL_BLEED_SIZES, sectionWidthAttrs } from "./section-width";

const CONTAINED = { sizes: "(min-width: 1344px) 1296px, calc(100vw - 48px)", mobileSizes: "calc(100vw - 32px)" };

test("the wrapper mirrors the width setting; anything but full reads as contained", () => {
    assert.deepEqual(sectionWidthAttrs({ width: "full" }), { "data-setting-width": "full" });
    assert.deepEqual(sectionWidthAttrs({ width: "contained" }), { "data-setting-width": "contained" });
    assert.deepEqual(sectionWidthAttrs({}), { "data-setting-width": "contained" });
    assert.deepEqual(sectionWidthAttrs({ width: "wide" }), { "data-setting-width": "contained" });
    assert.deepEqual(sectionWidthAttrs({ width: null }), { "data-setting-width": "contained" });
});

test("a shopper's contained banner keeps its container sizes; full asks for the viewport", () => {
    assert.equal(bannerSizes("contained", false, CONTAINED), CONTAINED);
    assert.deepEqual(bannerSizes("full", false, CONTAINED), { sizes: "100vw", mobileSizes: "100vw" });
});

test("the page grid spans only a full wrapper, and nothing in the width CSS uses viewport units", () => {
    const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    const block = (name: string) => {
        const start = css.indexOf(`@utility ${name} {`);
        assert.ok(start >= 0, `@utility ${name} exists`);
        const end = css.indexOf("\n}\n", start);
        return css.slice(start, end);
    };
    const grid = block("shop-grid");
    assert.match(grid, /& > \[data-section\] > \[data-setting-width="full"\] \{\s*grid-column: full;/);
    for (const name of ["shop-grid", "bleed", "bleed-flat", "bleed-still", "bleed-cap", "bleed-ps", "bleed-start", "bleed-end"]) {
        assert.doesNotMatch(block(name), /\d(vw|svw|dvw|lvw)\b/, `${name} avoids viewport widths (scrollbar overflow)`);
    }
});

test("the canvas always asks for full-width art, so a width flip without a render stays sharp", () => {
    assert.equal(bannerSizes("contained", true, CONTAINED), FULL_BLEED_SIZES);
    assert.equal(bannerSizes("full", true, CONTAINED), FULL_BLEED_SIZES);
});
