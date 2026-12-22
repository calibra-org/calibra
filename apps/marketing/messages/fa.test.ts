import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import estedad from "../src/fonts/estedad/ranges.json";

import fa from "./fa.json";

/**
 * Copy hygiene for the Persian catalog (PLAN §3.1, §3.4 "Persian rules"). Every check reports the
 * offending message paths, so a failure names the string to fix rather than just failing.
 */

type Tree = { [key: string]: string | Tree };

/** Every leaf of the catalog as `[dotted.path, value]`. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
    return Object.entries(tree).flatMap(([key, value]): [string, string][] => {
        const path = prefix ? `${prefix}.${key}` : key;
        return typeof value === "string" ? [[path, value]] : leaves(value, path);
    });
}

const MESSAGES = leaves(fa as Tree);

/** The text a reader sees as Persian: `<bdi>…</bdi>` spans and ICU `{arguments}` removed. */
function persianText(value: string): string {
    return value.replace(/<bdi>[\s\S]*?<\/bdi>/g, " ").replace(/\{[^{}]*\}/g, " ");
}

/** Paths of the messages whose value satisfies `test`. */
function offenders(test: (value: string) => boolean): string[] {
    return MESSAGES.filter(([, value]) => test(value)).map(([path]) => path);
}

/**
 * Owner-gated strings (PLAN §6) that stay empty until the owner supplies them; their sections or
 * items are not rendered while empty. Anything else empty is an unfinished string.
 */
const OWNER_GATED_EMPTY = new Set(["support.sub", "faq.payouts.a"]);

/**
 * Latin text outside `<bdi>` that cannot be wrapped, because it renders where markup cannot (an
 * input placeholder). Each entry is a whole message path, never a pattern.
 */
const LATIN_ALLOWED = new Set(["lead.shopPlaceholder", "signup.shop.slugPlaceholder"]);

/** Verb forms most often typed without the ZWNJ after «می» (`میشود` for «می‌شود»). */
const JOINED_MI =
    /(?:^|[^؀-ۿ‌])می(?:شود|شوند|کنید|کند|کنیم|رسد|گیرد|گیرید|گیریم|دهد|دهید|دهیم|بینید|بیند|خرد|خرند|ماند|آید|توانید|تواند|خواهید|فرستد|پردازد|پردازید|گذارید)/;

describe("fa.json copy hygiene", () => {
    it("has the namespaces of PLAN §3.1", () => {
        expect(Object.keys(fa)).toEqual(
            expect.arrayContaining([
                "nav",
                "hero",
                "rails",
                "manifesto",
                "dm",
                "ch",
                "craft",
                "continuity",
                "support",
                "faq",
                "final",
                "lead",
                "footer",
                "start",
                "notFound",
                "error",
                "legal",
            ]),
        );
        expect(Object.keys(fa.ch)).toEqual(["build", "sell", "ship", "know"]);
    });

    it("leaves only owner-gated strings empty", () => {
        expect(offenders((value) => value.trim() === "").filter((path) => !OWNER_GATED_EMPTY.has(path))).toEqual([]);
    });

    it("uses Persian ی and ک, never the Arabic U+064A / U+0643", () => {
        expect(offenders((value) => /[يك]/.test(value))).toEqual([]);
    });

    it("has no tatweel (U+0640)", () => {
        expect(offenders((value) => value.includes("ـ"))).toEqual([]);
    });

    it("joins «می‌» and «‌ها» with a ZWNJ, never a space or nothing", () => {
        expect(offenders((value) => /(?:^|[\s«(])می [؀-ۿ]/.test(value))).toEqual([]);
        expect(offenders((value) => /[؀-ۿ] ها(?:ی|یی|یتان|یشان)?(?=[\s.،؛:!؟»)]|$)/.test(value))).toEqual([]);
        expect(offenders((value) => JOINED_MI.test(value))).toEqual([]);
    });

    it("writes pronoun suffixes per Farhangestan (joined after a consonant) and «اینجا» joined", () => {
        expect(offenders((value) => /فروشگاه‌تان|سفارش‌تان|خیال‌تان|این‌جا/.test(value))).toEqual([]);
    });

    it("writes digits in Persian outside <bdi>", () => {
        expect(offenders((value) => /[0-9]/.test(persianText(value)))).toEqual([]);
    });

    it("keeps Latin words inside <bdi>", () => {
        expect(offenders((value) => /[A-Za-z]/.test(persianText(value))).filter((path) => !LATIN_ALLOWED.has(path))).toEqual([]);
    });

    /**
     * U+200E / U+200F only steady the outer edges of a run; they do not isolate it, so a masked
     * phone number with spaces inside still reverses its groups in RTL. An LTR argument goes in
     * `<bdi>{arg}</bdi>`, which the renderer outputs with `dir="ltr"`.
     */
    it("isolates LTR arguments with <bdi>, never LRM/RLM marks around {arg}", () => {
        expect(offenders((value) => /[\u200E\u200F]\{|\}[\u200E\u200F]/.test(value))).toEqual([]);
    });

    it("draws no arrow glyphs (arrows are icons from #/icons)", () => {
        expect(offenders((value) => /[←-⇿⟵-⟿]/.test(value))).toEqual([]);
    });
});

const SRC = join(import.meta.dirname, "..", "src");

/** Every source file under `src/`, as paths relative to it. */
function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(path);
        return /\.(?:tsx?|css|mjs|js)$/.test(entry.name) ? [relative(SRC, path)] : [];
    });
}

describe("no third-party origins in src", () => {
    /**
     * Lint cannot see a remote font or script URL (it is not an import specifier), so this grep is
     * the static half of "no request leaves raayti.com"; `scripts/check-no-third-party.mjs` (P1) is
     * the runtime half. `lib/site.ts` builds the site's own origin; tests may name URLs they assert on.
     */
    it("spells an absolute http(s) URL only in lib/site.ts", () => {
        const strays = sourceFiles(SRC)
            .filter((file) => file !== join("lib", "site.ts") && !/\.test\.tsx?$/.test(file))
            .filter((file) => /https?:\/\//.test(readFileSync(join(SRC, file), "utf8")));
        expect(strays).toEqual([]);
    });
});

/**
 * Messages drawn in `font-display` (Estedad 600): the logo word, the H1, the manifesto, every
 * chapter title, the FAQ, continuity and support titles, the final CTA, and the H1 of every other
 * page (`/start`, the legal pages, the 404 and the error page). Estedad is a subset, and a character outside it
 * falls through to Vazirmatn mid-line, so display copy must stay inside the face's `unicode-range`.
 */
const DISPLAY_PATH =
    /^(?:brand\.name|hero\.title|manifesto\.(?:lead|rest)|dm\.title|ch\.[^.]+\.title|faq\.title|final\.title|continuity\.title|support\.title|lead\.title|notFound\.title|error\.title|legal\.[^.]+\.title|signup\.[^.]+\.title|brandPage\.(?:title|[^.]+\.title|type\.displaySample))$/;

/** Whether `cp` is inside a CSS `unicode-range` list. */
function inUnicodeRange(range: string, cp: number): boolean {
    return range.split(",").some((part) => {
        const [a, b = a] = part.replace("U+", "").split("-");
        return cp >= Number.parseInt(a!, 16) && cp <= Number.parseInt(b!, 16);
    });
}

describe("display copy", () => {
    it("draws every character in Estedad, never a fallback face", () => {
        const display = MESSAGES.filter(([path]) => DISPLAY_PATH.test(path));
        expect(display.length).toBeGreaterThan(0);
        const strays = display.flatMap(([path, value]) =>
            [...value.replace(/<\/?bdi>/g, "").replace(/\{[^{}]*\}/g, "")]
                .filter((ch) => !inUnicodeRange(estedad.display, ch.codePointAt(0)!))
                .map((ch) => `${path}: U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`),
        );
        expect(strays).toEqual([]);
    });
});
