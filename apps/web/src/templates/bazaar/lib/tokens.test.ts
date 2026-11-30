import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { describe, it } from "node:test";

import { AA, contrast, DEFAULT_ACCENT, neutrals, type Oklch, parseOklch } from "#/lib/tenant/branding";
import {
    BAZAAR_COLOR_TOKENS,
    BAZAAR_RADII,
    bazaarAccentRoles,
    bazaarAccentTextRoles,
    bazaarThemeFromSettings,
    bazaarThemeStylesheet,
    dealRolesReadable,
    NON_TEXT,
} from "#/templates/bazaar/lib/tokens";

const BRANDS: Record<string, Oklch> = {
    default: DEFAULT_ACCENT,
    sky: parseOklch("oklch(60% 0.16 230)")!,
    lemon: parseOklch("oklch(88% 0.17 100)")!,
    coral: parseOklch("oklch(68% 0.19 30)")!,
    forest: parseOklch("oklch(42% 0.1 150)")!,
    nearBlack: parseOklch("oklch(15% 0.02 260)")!,
    nearWhite: parseOklch("oklch(97% 0.02 90)")!,
    violet: parseOklch("oklch(55% 0.25 300)")!,
};

const STYLES = new URL("../styles.css", import.meta.url);
const BAZAAR_ROOT = new URL("../", import.meta.url);
const APP_ROOT = new URL("../../../app/bazaar/", import.meta.url);

function sourceFiles(dir: URL): URL[] {
    const out: URL[] = [];
    for (const name of readdirSync(dir)) {
        const url = new URL(name, dir);
        if (statSync(url).isDirectory()) out.push(...sourceFiles(new URL(`${name}/`, dir)));
        else if (/\.(tsx?|css)$/.test(name) && !name.endsWith(".test.ts")) out.push(url);
    }
    return out;
}

describe("bazaar deal roles", () => {
    for (const [name, brand] of Object.entries(BRANDS)) {
        it(`keeps deal text AA on both gradient stops for ${name}`, () => {
            const roles = bazaarAccentRoles(brand);
            assert.ok(dealRolesReadable(roles), JSON.stringify(roles));
        });
    }

    it("makes the strong stop visibly different from the fill", () => {
        const roles = bazaarAccentRoles(DEFAULT_ACCENT);
        assert.ok(Math.abs(roles.dealStrong.l - roles.deal.l) >= 0.03 || roles.dealStrong.h !== roles.deal.h);
    });
});

describe("bazaar accent text roles", () => {
    for (const [name, brand] of Object.entries(BRANDS)) {
        it(`keeps accent ink AA on the surface, the muted well and the soft fill, and the ring 3:1, for ${name}`, () => {
            const { accentSoft, accentInk, ring, controlBorder } = bazaarAccentTextRoles(brand);
            const ramp = neutrals(brand.h);
            for (const fill of [ramp.surface!, ramp.muted!, accentSoft]) {
                assert.ok(contrast(accentInk, fill) >= AA, `${name}: ink ${contrast(accentInk, fill).toFixed(2)}`);
            }
            for (const fill of [ramp.surface!, ramp.muted!]) {
                assert.ok(contrast(ring, fill) >= NON_TEXT, `${name}: ring ${contrast(ring, fill).toFixed(2)}`);
                assert.ok(
                    contrast(controlBorder, fill) >= NON_TEXT,
                    `${name}: control ${contrast(controlBorder, fill).toFixed(2)}`,
                );
            }
        });
    }
});

describe("bazaarThemeStylesheet", () => {
    it("overrides the shared ring with a full-strength one", () => {
        const css = bazaarThemeStylesheet({ accent: "oklch(60% 0.16 230)" } as never);
        const rings = [...css.matchAll(/--color-ring:([^;}]+)/g)].map((m) => m[1]);
        assert.equal(rings.length, 2);
        assert.doesNotMatch(rings[1]!, /\//);
    });

    it("extends the shared shop theme with the deal roles, light only", () => {
        const css = bazaarThemeStylesheet({ accent: "oklch(60% 0.16 230)" } as never);
        assert.match(css, /--color-accent:oklch\(/);
        assert.match(css, /--color-deal-strong:oklch\(/);
        assert.match(css, /color-scheme:light/);
        assert.doesNotMatch(css, /prefers-color-scheme|dark/);
    });

    it("refuses a palette that could break out of the style tag", () => {
        const css = bazaarThemeStylesheet({ accent: "red}</style><script>" } as never);
        assert.doesNotMatch(css, /<|script/);
    });
});

describe("bazaar stylesheet tokens", () => {
    const css = readFileSync(STYLES, "utf8");

    it("defines every colour token components may use", () => {
        for (const token of BAZAAR_COLOR_TOKENS) {
            assert.match(css, new RegExp(`--color-${token}:`), `--color-${token} missing from styles.css`);
        }
    });

    it("never adds a dark scheme", () => {
        assert.doesNotMatch(css, /prefers-color-scheme/);
    });

    it("keeps dark variants out of the whole template", () => {
        const offenders = [...sourceFiles(BAZAAR_ROOT), ...sourceFiles(APP_ROOT)].filter((file) =>
            /(?<![\w-])dark:/.test(readFileSync(file, "utf8")),
        );
        assert.deepEqual(
            offenders.map((f) => f.pathname),
            [],
        );
    });
});

describe("Composer theme options in the stylesheet", () => {
    it("emits the corner radii of the chosen style (soft = the stylesheet's own values)", () => {
        const soft = bazaarThemeStylesheet({ accent: "oklch(60% 0.16 230)" });
        const styles = readFileSync(STYLES, "utf8");
        for (const [token, value] of Object.entries(BAZAAR_RADII.soft)) {
            assert.ok(soft.includes(`--radius-${token}:${value}`), token);
            assert.ok(styles.includes(`--radius-${token}: ${value};`), `styles.css ${token}`);
        }
        const round = bazaarThemeStylesheet({ accent: "oklch(60% 0.16 230)" }, { corners: "round" });
        assert.match(round, /--radius-banner:1\.5rem/);
        assert.match(bazaarThemeStylesheet(null, { corners: "sharp" }), /--radius-card:0\.25rem/);
    });

    it("points the font variables at the chosen pairing", () => {
        const css = bazaarThemeStylesheet(null, { fonts: "lalezar" });
        assert.match(css, /--font-heading:var\(--font-lalezar\)/);
        assert.match(css, /--font-sans:var\(--font-vazirmatn\)/);
        assert.match(css, /--font-heading-synthesis:none/);
    });

    it("never interpolates option values: unknown or hostile values fall back to the defaults", () => {
        const css = bazaarThemeStylesheet(
            { accent: "oklch(60% 0.16 230)" },
            { corners: "1px}</style><script>", fonts: "x);}body{display:none", neutral: "</style>" },
        );
        assert.doesNotMatch(css, /<|script|display:none/);
        assert.match(css, /--radius-card:0\.5rem/);
        assert.match(css, /--font-sans:var\(--font-vazirmatn\)/);
        assert.doesNotMatch(bazaarThemeStylesheet(null, { fonts: "__proto__" }), /undefined/);
    });

    it("renders a Composer theme the same way as the published branding", () => {
        const theme = { brand_color: "#0f766e", neutral: "warm", corners: "round", fonts: "kufi" };
        assert.equal(
            bazaarThemeFromSettings(theme),
            bazaarThemeStylesheet({ accent: "#0f766e" }, { neutral: "warm", corners: "round", fonts: "kufi" }),
        );
    });

    it("keeps accent text readable on the soft fill and every layer of every neutral ramp", () => {
        for (const mode of ["tinted", "pure", "warm"] as const) {
            for (const brand of Object.values(BRANDS)) {
                const { accentSoft, accentInk } = bazaarAccentTextRoles(brand, mode);
                assert.ok(contrast(accentInk, accentSoft) >= AA, mode);
                for (const layer of ["surface", "muted"]) assert.ok(contrast(accentInk, neutrals(brand.h, mode)[layer]!) >= AA);
            }
        }
    });
});
