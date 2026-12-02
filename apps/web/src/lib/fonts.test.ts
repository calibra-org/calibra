import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const dir = path.dirname(new URL(import.meta.url).pathname);
const ranges = JSON.parse(readFileSync(path.join(dir, "../fonts/vazirmatn/ranges.json"), "utf8")) as Record<
    "fa" | "latin" | "rest",
    string
>;
const source = readFileSync(path.join(dir, "fonts.ts"), "utf8");

/** Every code point of a `unicode-range` list. */
function codePoints(range: string): number[] {
    return range.split(",").flatMap((part) => {
        const [a, b = a] = part.replace("U+", "").split("-");
        const from = Number.parseInt(a!, 16);
        const to = Number.parseInt(b!, 16);
        return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    });
}

describe("Vazirmatn subset faces", () => {
    it("declare the unicode ranges the subset build wrote (next/font needs them as literals)", () => {
        for (const name of ["fa", "latin", "rest"] as const)
            assert.ok(source.includes(`value: "${ranges[name]}"`), `fonts.ts is missing the ${name} range`);
    });

    it("never overlap, so a character never pulls a second file", () => {
        const seen = new Map<number, string>();
        for (const name of ["fa", "latin", "rest"] as const)
            for (const cp of codePoints(ranges[name])) {
                assert.equal(seen.get(cp), undefined, `U+${cp.toString(16)} is in ${seen.get(cp)} and ${name}`);
                seen.set(cp, name);
            }
    });

    it("keep every Persian letter, digit and joiner in the preloaded file", () => {
        const fa = new Set(codePoints(ranges.fa));
        for (const ch of "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیءآأؤئةۀ۰۱۲۳۴۵۶۷۸۹٬٫٪،؛؟‌")
            assert.ok(fa.has(ch.codePointAt(0)!), `${ch} is not in the preloaded Persian file`);
    });
});
