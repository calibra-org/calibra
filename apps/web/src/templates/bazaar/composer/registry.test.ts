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
function rendererKeys(): string[] {
    return RENDERER_FILES.flatMap((file) => {
        const source = readFileSync(new URL(file, import.meta.url), "utf8");
        return [...source.matchAll(/^ {4}"(bazaar\.[a-z_]+)": \{/gm)].map((match) => match[1]!);
    }).sort();
}

test("every type of a rendered page has a renderer, and every renderer a manifest type", () => {
    const expected = new Set(
        RENDERED_PAGES.flatMap((page) => BAZAAR_MANIFEST.pages[page]!.zones.flatMap((zone) => zone.accepts)),
    );
    const rendered = rendererKeys();
    assert.deepEqual(rendered, [...expected].sort());
    for (const type of rendered) assert.ok(BAZAAR_MANIFEST.sections[type], `${type} is not in the manifest`);
});
