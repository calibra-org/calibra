import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    AA,
    accentFamily,
    brandMonogram,
    contrast,
    DEFAULT_ACCENT,
    neutrals,
    type Oklch,
    oklchHue,
    parseOklch,
    themeStylesheet,
} from "#/lib/tenant/branding";

const BRANDS: Record<string, Oklch> = {
    default: DEFAULT_ACCENT,
    sky: parseOklch("oklch(60% 0.16 230)")!,
    lemon: parseOklch("oklch(88% 0.17 100)")!,
    coral: parseOklch("oklch(68% 0.19 30)")!,
    forest: parseOklch("oklch(42% 0.1 150)")!,
    nearBlack: parseOklch("oklch(15% 0.02 260)")!,
    nearWhite: parseOklch("oklch(97% 0.02 90)")!,
};

describe("parseOklch", () => {
    it("reads percent and fractional lightness", () => {
        assert.deepEqual(parseOklch("oklch(60% 0.16 230)"), { l: 0.6, c: 0.16, h: 230 });
        assert.deepEqual(parseOklch("oklch(0.6 0.16 230)"), { l: 0.6, c: 0.16, h: 230 });
    });

    it("refuses other notations", () => {
        assert.equal(parseOklch("#ff0000"), null);
        assert.equal(oklchHue("rgb(1 2 3)"), null);
    });
});

describe("contrast", () => {
    it("matches WCAG for black on white", () => {
        assert.equal(Math.round(contrast({ l: 0, c: 0, h: 0 }, { l: 1, c: 0, h: 0 })), 21);
    });
});

describe("accentFamily", () => {
    for (const [name, brand] of Object.entries(BRANDS)) {
        it(`${name}: on-fill text and accent-as-text both reach AA`, () => {
            const family = accentFamily(brand);
            const ramp = neutrals(brand.h);
            assert.ok(contrast(family.accent, family.accentForeground) >= AA);
            for (const layer of ["background", "surface", "muted"]) {
                assert.ok(
                    contrast(family.accentInk, ramp[layer]!) >= AA,
                    `${layer}: ${contrast(family.accentInk, ramp[layer]!)}`,
                );
            }
        });
    }

    it("keeps the brand hue", () => {
        assert.equal(accentFamily(BRANDS.coral!).accent.h, BRANDS.coral!.h);
    });
});

describe("neutrals", () => {
    it("secondary text is AA on every layer", () => {
        const ramp = neutrals(230);
        for (const layer of ["background", "surface", "muted", "field", "raised"]) {
            assert.ok(contrast(ramp["muted-foreground"]!, ramp[layer]!) >= AA, layer);
        }
    });
});

describe("themeStylesheet", () => {
    it("emits a single light palette — shops have no dark scheme", () => {
        const css = themeStylesheet({
            background: "x",
            foreground: "x",
            muted: "x",
            mutedForeground: "x",
            border: "x",
            accent: "oklch(60% 0.16 230)",
            accentForeground: "oklch(99% 0 0)",
        });
        assert.match(css, /^:root\{--color-background:oklch\(98\.2% 0\.004 230\.0\)/);
        assert.match(css, /color-scheme:light\}$/);
        assert.doesNotMatch(css, /dark/);
    });

    it("falls back to the default accent for unreadable or unsafe values", () => {
        const css = themeStylesheet({
            background: "",
            foreground: "",
            muted: "",
            mutedForeground: "",
            border: "",
            accent: "red;}</style><script>",
            accentForeground: "",
        });
        assert.doesNotMatch(css, /script/);
        assert.match(css, /264\.0/);
        assert.match(themeStylesheet(null), /264\.0/);
    });
});

describe("brandMonogram", () => {
    it("takes the first grapheme", () => {
        assert.equal(brandMonogram(" aurora"), "A");
        assert.equal(brandMonogram("مهر"), "م");
    });
});
