// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every colour utility the shared panel-kit primitives use (`bg-overlay`, `border-input`, …) only
 * renders if this panel's Tailwind `@theme` maps it to a `--color-*` variable. A token rewrite once
 * dropped `--color-overlay` and the modal scrim behind dialogs, sheets and the command palette
 * silently disappeared. This scans panel-kit's sources for semantic colour utilities and asserts
 * each one is mapped here.
 */
const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const mapped = new Set([...css.matchAll(/--color-([a-z0-9-]+)\s*:/g)].map((m) => m[1]));

const PANEL_KIT_SRC = new URL("../../../../packages/panel-kit/src/", import.meta.url).pathname;

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
}

/** Tailwind's own palette and keywords, which need no mapping in this panel's theme. */
const BUILT_IN =
    /^(transparent|current|inherit|white|black|(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)$/;

/** The semantic colour names panel-kit's class strings reference (bg-*, text-*, border-*, ring-*, …). */
function usedColourNames(): string[] {
    const names = new Set<string>();
    const utility =
        /(?:^|[\s"'`:])(?:bg|text|border(?:-[trblxyse])?|ring|outline|fill|stroke|divide|placeholder|caret|accent)-([a-z]+(?:-[a-z]+)*)(?:\/\d+)?(?=[\s"'`]|$)/g;
    for (const file of sourceFiles(PANEL_KIT_SRC)) {
        for (const match of readFileSync(file, "utf8").matchAll(utility)) {
            const name = match[1]!;
            if (mapped.has(name) || BUILT_IN.test(name)) continue;
            names.add(name);
        }
    }
    return [...names];
}

describe("admin Tailwind theme", () => {
    it("maps the modal scrim used by dialogs, sheets and the command palette", () => {
        expect(mapped.has("overlay")).toBe(true);
    });

    it("maps every semantic colour panel-kit's primitives use", () => {
        /** Candidates that are colour names in panel-kit sources but have no `--color-*` mapping here. */
        const candidates = usedColourNames().filter((name) => css.includes(`--${name}:`));
        expect(candidates).toEqual([]);
    });
});
