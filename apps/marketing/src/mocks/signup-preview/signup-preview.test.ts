import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const APPS = path.join(import.meta.dirname, "../../../..");
interface Oklch {
    l: number;
    c: number;
    h: number;
}

/**
 * The storefront's own colour maths, loaded by path: this app's image is built without `apps/web`, so an
 * `import` the type check follows would fail there.
 */
// oxlint-disable-next-line raayti/no-render-clock -- a unit test, never part of a render
const { accentFamily, fitLightness, parseBrandColor, toHex } = (await import(
    path.join(APPS, "web/src/lib/tenant/branding.ts")
)) as {
    accentFamily: (accent: Oklch) => { accent: Oklch; accentForeground: Oklch };
    fitLightness: (color: Oklch, against: Oklch, direction: "darker" | "lighter", ratio: number) => Oklch;
    parseBrandColor: (value: string) => Oklch | null;
    toHex: (color: Oklch) => string;
};
const tokens = readFileSync(path.join(APPS, "marketing/src/styles/tokens.css"), "utf8");

/** A `--name: H S% L%` token as `#rrggbb`. */
function tokenHex(name: string): string {
    const match = new RegExp(`${name}: ([\\d.]+) ([\\d.]+)% ([\\d.]+)%`).exec(tokens);
    const [h, s, l] = match!.slice(1).map(Number) as [number, number, number];
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const channel = (n: number) => {
        const k = (n + h / 30) % 12;
        const value = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(value * 255)
            .toString(16)
            .padStart(2, "0");
    };
    return `#${channel(0)}${channel(8)}${channel(4)}`;
}

describe("the accent the sign-up preview wears", () => {
    /** What the API stores for a new shop. */
    const source = readFileSync(path.join(APPS, "api/app/services/storefront_branding_service.ts"), "utf8");
    const stored = /accent: "(oklch\([^"]+\))"/.exec(source)![1]!;
    const { accent, accentForeground } = accentFamily(parseBrandColor(stored)!);

    it("is a new shop's, as the storefront renders it", () => {
        expect(tokenHex("--mk-new-shop-accent")).toBe(toHex(accent));
    });

    it("deepens like the storefront's banner (bazaarAccentRoles)", () => {
        const shifted = { l: accent.l - 0.09, c: accent.c * 1.05, h: accent.h + 12 };
        expect(tokenHex("--mk-new-shop-accent-strong")).toBe(toHex(fitLightness(shifted, accentForeground, "darker", 4.6)));
    });
});
