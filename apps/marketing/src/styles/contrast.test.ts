import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * WCAG contrast of the text pairs the landing relies on (analysis 11 §2.2), computed from the
 * copied tokens themselves, so a palette change that breaks AA on the landing fails here even when
 * the admin's own pairs still pass.
 */

const css = readFileSync(path.join(import.meta.dirname, "tokens.css"), "utf8");

/** The light `:root` value of a palette step (`--gray-12` → `[240, 7, 16]`). */
function hslOf(name: string): [number, number, number] {
    const match = new RegExp(`${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%;`).exec(css);
    if (match === null) throw new Error(`${name} is not an HSL triple in tokens.css`);
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** HSL (degrees, percent, percent) → sRGB channels in 0–1. */
function hslToRgb([h, s, l]: [number, number, number]): [number, number, number] {
    const sat = s / 100;
    const light = l / 100;
    const k = (n: number) => (n + h / 30) % 12;
    const a = sat * Math.min(light, 1 - light);
    const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0), f(8), f(4)];
}

/** WCAG 2 relative luminance of an sRGB colour. */
function luminance(rgb: [number, number, number]): number {
    const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
}

const WHITE: [number, number, number] = [1, 1, 1];
const canvas = hslToRgb(hslOf("--gray-1"));

describe("landing text contrast (AA, 4.5:1)", () => {
    it.each([
        ["--gray-12 (headings, --foreground) on the canvas", hslOf("--gray-12")],
        ["--gray-11 (body, --muted-foreground) on the canvas", hslOf("--gray-11")],
        ["--gray-10 (quiet text, --faint) on the canvas", hslOf("--gray-10")],
        ["--violet-11 (text links, --link) on the canvas", hslOf("--violet-11")],
    ])("%s", (_, colour) => {
        expect(contrast(hslToRgb(colour), canvas)).toBeGreaterThanOrEqual(4.5);
    });

    it("white on --violet-9 (the primary CTA fill)", () => {
        expect(contrast(WHITE, hslToRgb(hslOf("--violet-9")))).toBeGreaterThanOrEqual(4.5);
    });

    it("--gray-10 (quiet text) on white cards", () => {
        expect(contrast(hslToRgb(hslOf("--gray-10")), WHITE)).toBeGreaterThanOrEqual(4.5);
    });

    it("--brand-purple is never a text or CTA fill: white on it stays under AA, as the token comment says", () => {
        expect(contrast(WHITE, hslToRgb(hslOf("--brand-purple")))).toBeLessThan(4.5);
    });

    it("the helper agrees with known values (black on white is 21:1)", () => {
        expect(contrast([0, 0, 0], WHITE)).toBeCloseTo(21, 5);
    });
});
