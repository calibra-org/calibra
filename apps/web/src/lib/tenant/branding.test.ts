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
    parseBrandColor,
    parseHex,
    parseOklch,
    readAccent,
    readNeutral,
    themeStylesheet,
    WARM_HUE,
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

describe("Composer theme inputs", () => {
    it("reads a custom hex brand colour as OKLCH", () => {
        const teal = parseHex("#0f766e")!;
        assert.ok(Math.abs(teal.l - 0.511) < 0.01, String(teal.l));
        assert.ok(Math.abs(teal.h - 186) < 2, String(teal.h));
        assert.deepEqual(parseBrandColor("oklch(60% 0.16 230)"), { l: 0.6, c: 0.16, h: 230 });
        assert.equal(parseHex("#fff"), null);
        assert.equal(parseHex("#ff00zz"), null);
        assert.equal(readAccent({ accent: "#0f766e" }).h, teal.h);
    });

    it("pure neutrals carry no chroma, warm ones a fixed warm hue", () => {
        for (const value of Object.values(neutrals(250, "pure"))) assert.equal(value.c, 0);
        for (const value of Object.values(neutrals(250, "warm"))) assert.equal(value.h, WARM_HUE);
        assert.deepEqual(neutrals(250), neutrals(250, "tinted"));
    });

    for (const mode of ["tinted", "pure", "warm"] as const) {
        it(`${mode}: accent text and secondary text stay AA`, () => {
            for (const brand of Object.values(BRANDS)) {
                const family = accentFamily(brand, mode);
                const ramp = neutrals(brand.h, mode);
                assert.ok(contrast(family.accent, family.accentForeground) >= AA);
                for (const layer of ["background", "surface", "muted"]) {
                    assert.ok(contrast(family.accentInk, ramp[layer]!) >= AA, `${mode} ${layer}`);
                    assert.ok(contrast(ramp["muted-foreground"]!, ramp[layer]!) >= AA, `${mode} ${layer}`);
                }
            }
        });
    }

    it("treats an unknown neutral mode as tinted", () => {
        assert.equal(readNeutral("neon"), "tinted");
        assert.equal(readNeutral(undefined), "tinted");
        assert.equal(readNeutral("warm"), "warm");
        assert.equal(themeStylesheet({ accent: "oklch(60% 0.16 230)" }, { neutral: "pure" }).includes("0.004"), false);
    });
});
