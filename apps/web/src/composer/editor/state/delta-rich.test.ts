import type { DesignDocument, SectionInstance } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import { frameDelta, fullPatch } from "./delta";

/** A content page holding one rich text (the editor merges a page's body in under `content`). */
function pageWith(settings: Record<string, unknown>): DesignDocument {
    const section: SectionInstance = { id: "s_rich_0001", type: "bazaar.rich_text", v: 1, settings };
    return {
        schema: 2,
        template: "bazaar",
        theme: BAZAAR_MANIFEST.theme.defaults(),
        site: BAZAAR_MANIFEST.site!.defaultComposition(),
        pages: { content: { zones: { main: [section] }, settings: {} } },
    };
}

const doc = (blocks: unknown[]) => ({ fa: { v: 1, blocks } });
const para = (text: string) => ({ t: "p", runs: [{ text }] });

test("writing a rich text is a structured patch, no server render", () => {
    const before = pageWith({ body: doc([{ t: "h2", text: "A" }, para("one")]), toc: true });
    const after = pageWith({ body: doc([{ t: "h2", text: "A" }, para("one and two")]), toc: true });
    const delta = frameDelta(before, after, "content", BAZAAR_MANIFEST);
    assert.equal(delta.render, false);
    assert.deepEqual(delta.patch.riches, [
        { key: "s_rich_0001:body", value: after.pages.content!.zones.main![0]!.settings.body },
    ]);
});

test("a changed level-2 heading re-renders the table of contents, only when it is shown", () => {
    const before = { body: doc([{ t: "h2", text: "A" }, para("x")]) };
    const after = { body: doc([{ t: "h2", text: "B" }, para("x")]) };
    const withToc = frameDelta(pageWith({ ...before, toc: true }), pageWith({ ...after, toc: true }), "content", BAZAAR_MANIFEST);
    assert.equal(withToc.render, true);
    assert.equal(withToc.patch.riches?.length, 1);
    const without = frameDelta(pageWith(before), pageWith(after), "content", BAZAAR_MANIFEST);
    assert.equal(without.render, false);
});

test("a freshly loaded frame gets every rich text's value", () => {
    const body = doc([para("hello")]);
    const patch = fullPatch(pageWith({ body }), "content", BAZAAR_MANIFEST);
    assert.deepEqual(patch.riches, [{ key: "s_rich_0001:body", value: body }]);
    const empty = fullPatch(pageWith({}), "content", BAZAAR_MANIFEST);
    assert.equal(empty.riches, undefined);
});
