import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Drift guard for the copied admin tokens (PLAN §4 P1.3, analysis 03 §6.4). `tokens.css` and the
 * `@theme inline` map in `globals.css` copy the admin's LIGHT values; when the admin palette moves,
 * this fails until the copy moves with it. A small regex parser, so the test needs no panel-kit
 * import (README decision C5).
 */

const here = import.meta.dirname;
const read = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const admin = read(path.join(here, "../../../admin/src/styles/globals.css"));
const tokensFile = readFileSync(path.join(here, "tokens.css"), "utf8");
const copied = tokensFile.slice(0, tokensFile.indexOf("/*  marketing-only")).replace(/\/\*[\s\S]*?\*\//g, "");
const globals = read(path.join(here, "globals.css"));

interface Block {
    selector: string;
    body: string;
}

/** The top-level `selector { body }` blocks of a stylesheet (braces matched, comments stripped). */
function blocks(css: string): Block[] {
    const out: Block[] = [];
    let depth = 0;
    let start = 0;
    let open = 0;
    for (let i = 0; i < css.length; i += 1) {
        if (css[i] === "{") {
            if (depth === 0) open = i;
            depth += 1;
        } else if (css[i] === "}") {
            depth -= 1;
            if (depth === 0) {
                out.push({ selector: css.slice(start, open).trim().split(/;\s*/).pop()!.trim(), body: css.slice(open + 1, i) });
                start = i + 1;
            }
        }
    }
    return out;
}

/** `--name: value;` declarations of a block body, whitespace collapsed. */
function declarations(body: string): Map<string, string> {
    const map = new Map<string, string>();
    for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) map.set(match[1]!, match[2]!.replace(/\s+/g, " ").trim());
    return map;
}

/**
 * The light declarations of a stylesheet, keyed by `selector` (`:root`, `@theme`, `@theme inline`,
 * `html[lang="fa"]`). A block holding a `@variant` (the admin's dark remaps) is skipped.
 */
function lightTokens(css: string): Map<string, Map<string, string>> {
    const out = new Map<string, Map<string, string>>();
    for (const { selector, body } of blocks(css)) {
        if (body.includes("@variant")) continue;
        const merged = out.get(selector) ?? new Map<string, string>();
        for (const [name, value] of declarations(body)) merged.set(name, value);
        out.set(selector, merged);
    }
    return out;
}

const adminTokens = lightTokens(admin);
const copiedTokens = lightTokens(copied);
const themeInline = lightTokens(globals).get("@theme inline")!;

/**
 * Admin light tokens the landing does not copy, each for a reason: `--font-sans` names Inter, which
 * marketing never loads (`globals.css` declares its own stack); the skeleton pair drives the admin's
 * loading shimmer, and a prerendered static page never shows a loading state. A token the admin adds
 * later fails the test until it is copied or listed here.
 */
const NOT_COPIED = new Set(["--font-sans", "--skeleton-base", "--skeleton-highlight"]);

describe("tokens.css mirrors the admin's light tokens", () => {
    for (const selector of [":root", "@theme", 'html[lang="fa"]']) {
        it(`${selector}: every admin light token is copied with the admin's value`, () => {
            const source = adminTokens.get(selector)!;
            const copy = copiedTokens.get(selector) ?? new Map<string, string>();
            const drift = [...source]
                .filter(([name]) => !NOT_COPIED.has(name))
                .filter(([name, value]) => copy.get(name) !== value)
                .map(([name, value]) => `${name}: admin "${value}", marketing "${copy.get(name) ?? "(missing)"}"`);
            expect(drift).toEqual([]);
        });

        it(`${selector}: copies nothing the admin does not have`, () => {
            const source = adminTokens.get(selector)!;
            const extra = [...(copiedTokens.get(selector) ?? new Map<string, string>()).keys()].filter(
                (name) => !source.has(name),
            );
            expect(extra).toEqual([]);
        });
    }

    it("copies the palette (a spot check that the parser read the right blocks)", () => {
        expect(copiedTokens.get(":root")!.get("--gray-1")).toBe("240 11.1% 98.2%");
        expect(copiedTokens.get(":root")!.get("--primary")).toBe("var(--violet-9)");
        expect(copiedTokens.get("@theme")!.get("--text-kpi")).toBe("1.375rem");
    });

    it("copies no dark remap", () => {
        expect(tokensFile.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/theme-dark|\.dark\b|prefers-color-scheme/);
    });
});

describe("globals.css maps the theme like the admin", () => {
    it("copies every admin colour and radius utility with the admin's value", () => {
        const source = adminTokens.get("@theme inline")!;
        const drift = [...source]
            .filter(([name, value]) => themeInline.get(name) !== value)
            .map(([name, value]) => `${name}: admin "${value}", marketing "${themeInline.get(name) ?? "(missing)"}"`);
        expect(drift).toEqual([]);
    });

    it("maps the shadow tokens the admin's map lost (analysis 03 §2.2), and leaves shadow-xs as the admin does", () => {
        expect(themeInline.has("--shadow-xs")).toBe(false);
        expect(themeInline.get("--shadow-popover")).toBe("var(--shadow-popover-value)");
        expect(themeInline.get("--shadow-modal")).toBe("var(--shadow-modal-value)");
    });

    it("never names Inter, which the landing does not load", () => {
        expect(globals).not.toMatch(/font-inter/);
        expect(copied).not.toMatch(/font-inter/);
    });
});
