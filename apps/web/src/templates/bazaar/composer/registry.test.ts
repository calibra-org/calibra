import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { RENDERER_FILES, RENDERED_PAGES } from "./registry-pages";

/**
 * Renderer ↔ manifest parity. The renderer modules are server components (TSX), which Node's test
 * runner cannot load, so the registry's keys are read from their source: every renderer map entry
 * is a line `"bazaar.<type>": {` at the map's indentation.
 */
function rendererKeys(files: readonly string[] = RENDERER_FILES): string[] {
    const keys = files.flatMap((file) => {
        const source = readFileSync(new URL(file, import.meta.url), "utf8");
        return [...source.matchAll(/^ {4}"(bazaar\.[a-z_]+)": \{/gm)].map((match) => match[1]!);
    });
    return [...new Set(keys)].sort();
}

/** A rendered page's definition: a fixed page, or the content page (`pageDefinitionOf`). */
const definitionOf = (page: string) => (page === "content" ? BAZAAR_MANIFEST.contentPage! : BAZAAR_MANIFEST.pages[page]!);

/** The section types a page's own zones accept (the site footer is rendered by the footer registry). */
const acceptedBy = (page: string) => definitionOf(page).zones.flatMap((zone) => (zone.site ? [] : zone.accepts));

test("every type of a rendered page has a renderer, and every renderer a manifest type", () => {
    const expected = new Set([
        ...RENDERED_PAGES.flatMap(acceptedBy),
        ...(BAZAAR_MANIFEST.site?.zones.flatMap((zone) => zone.accepts) ?? []),
    ]);
    const rendered = rendererKeys();
    assert.deepEqual(rendered, [...expected].sort());
    for (const type of rendered) assert.ok(BAZAAR_MANIFEST.sections[type], `${type} is not in the manifest`);
});

test("the content page renders exactly what its main zone accepts, reused renderers included", () => {
    assert.deepEqual(rendererKeys(["content/sections.tsx"]), [...new Set(acceptedBy("content"))].sort());
});
