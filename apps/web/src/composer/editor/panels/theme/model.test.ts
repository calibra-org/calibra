import { BAZAAR_THEME } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseBrandColor } from "#/lib/tenant/branding";
import { BAZAAR_FONT_PAIRINGS } from "#/templates/bazaar/lib/tokens";

import { contrastNote, cornerRadius, cssColor, hexFor, isSwatch, pairingFonts } from "./model";

describe("theme panel model", () => {
    it("paints every vetted swatch and preset", () => {
        for (const color of [...BAZAAR_THEME.swatches, ...BAZAAR_THEME.presets.map((p) => p.values.brand_color)]) {
            assert.match(cssColor(color) ?? "", /^oklch\(/, color);
        }
        assert.equal(cssColor("red"), null);
    });

    it("recognises swatches whatever the spacing or case", () => {
        assert.ok(isSwatch("oklch(58%  0.11 185)", BAZAAR_THEME.swatches));
        assert.ok(!isSwatch("#123456", BAZAAR_THEME.swatches));
    });

    it("round-trips a custom hex colour through the colour input", () => {
        for (const hex of ["#c2410c", "#0f766e", "#1d4ed8", "#000000", "#ffffff"]) {
            assert.equal(hexFor(hex.toUpperCase()), hex);
            const parsed = parseBrandColor(hex)!;
            assert.equal(hexFor(`oklch(${(parsed.l * 100).toFixed(4)}% ${parsed.c.toFixed(6)} ${parsed.h.toFixed(3)})`), hex);
        }
    });

    it("explains what the engine did with the colour", () => {
        assert.equal(contrastNote("oklch(45% 0.09 250)", "tinted").key, "contrastOk");
        assert.equal(contrastNote("oklch(75% 0.16 80)", "tinted").key, "contrastInk");
        assert.equal(contrastNote("oklch(66% 0.17 55)", "tinted").key, "contrastAdjusted");
        for (const swatch of BAZAAR_THEME.swatches) {
            assert.ok(Number(contrastNote(swatch, "pure").ratio) >= 4.5, swatch);
        }
    });

    it("maps corners and fonts from lookup tables, with safe fallbacks", () => {
        assert.equal(cornerRadius("sharp"), "0.25rem");
        assert.equal(cornerRadius("nope"), "0.5rem");
        assert.match(pairingFonts("lalezar").heading, /--font-lalezar/);
        assert.match(pairingFonts("nope").body, /--font-vazirmatn/);
    });

    it("has a pairing for every font the manifest offers", () => {
        for (const font of BAZAAR_THEME.fonts) assert.ok(BAZAAR_FONT_PAIRINGS[font.key], font.key);
    });
});
