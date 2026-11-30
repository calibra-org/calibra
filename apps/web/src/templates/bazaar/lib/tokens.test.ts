import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { describe, it } from "node:test";

import { AA, contrast, DEFAULT_ACCENT, neutrals, type Oklch, parseOklch } from "#/lib/tenant/branding";
import {
    BAZAAR_COLOR_TOKENS,
    bazaarAccentRoles,
    bazaarAccentTextRoles,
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
