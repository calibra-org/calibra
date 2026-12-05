import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `next/font/local` accepts only literal options, so `fonts.ts` repeats each `unicode-range` the
 * subset builds wrote. These checks keep the literals equal to the builds' `ranges.json`, and keep
 * the preloaded files inside the font budget (PLAN §4 P1: the three critical files ≤ 84 KB).
 */

const FONTS = path.join(import.meta.dirname, "..", "fonts");
const source = readFileSync(path.join(import.meta.dirname, "fonts.ts"), "utf8");
const vazirmatn = JSON.parse(readFileSync(path.join(FONTS, "vazirmatn/ranges.json"), "utf8")) as Record<
    "fa" | "latin" | "rest",
    string
>;
const estedad = JSON.parse(readFileSync(path.join(FONTS, "estedad/ranges.json"), "utf8")) as {
    weight: number;
    display: string;
};

/** Every code point of a `unicode-range` list. */
function codePoints(range: string): number[] {
    return range.split(",").flatMap((part) => {
        const [a, b = a] = part.replace("U+", "").split("-");
        const from = Number.parseInt(a!, 16);
        const to = Number.parseInt(b!, 16);
        return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    });
}

const size = (file: string) => statSync(path.join(FONTS, file)).size;

describe("font faces", () => {
    it("declare the unicode ranges the subset builds wrote", () => {
        for (const name of ["fa", "latin", "rest"] as const) expect(source).toContain(`value: "${vazirmatn[name]}"`);
        expect(source).toContain(`value: "${estedad.display}"`);
        expect(source).toContain(`weight: "${estedad.weight}"`);
    });

    it("never overlap Vazirmatn's files, so a character never pulls a second one", () => {
        const seen = new Map<number, string>();
        for (const name of ["fa", "latin", "rest"] as const)
            for (const cp of codePoints(vazirmatn[name])) {
                expect(seen.get(cp), `U+${cp.toString(16)} is in ${seen.get(cp)} and ${name}`).toBeUndefined();
                seen.set(cp, name);
            }
    });

    it("draw every Persian letter, digit and joiner of a display line in Estedad", () => {
        const display = new Set(codePoints(estedad.display));
        for (const ch of "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیءآأؤئۀ۰۱۲۳۴۵۶۷۸۹٬٫٪،؛؟.‌«»")
            expect(display.has(ch.codePointAt(0)!), `${ch} is not in the Estedad subset`).toBe(true);
    });

    it("never import from Google Fonts", () => {
        expect(source.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/next\/font\/google/);
    });

    it("preload Vazirmatn's fa + latin files and Estedad, and keep them under budget", () => {
        expect(size("vazirmatn/vazirmatn-fa.woff2")).toBeLessThanOrEqual(24 * 1024);
        expect(size("vazirmatn/vazirmatn-latin.woff2")).toBeLessThanOrEqual(32 * 1024);
        expect(size("estedad/estedad-800.woff2")).toBeLessThanOrEqual(30 * 1024);
        const critical =
            size("vazirmatn/vazirmatn-fa.woff2") + size("vazirmatn/vazirmatn-latin.woff2") + size("estedad/estedad-800.woff2");
        expect(critical).toBeLessThanOrEqual(84 * 1024);
        /** `rest` is the only face that opts out of preloading. */
        expect(source.match(/preload: false/g)).toHaveLength(1);
    });
});
