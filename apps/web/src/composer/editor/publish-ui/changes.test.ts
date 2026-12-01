import { applyCommand, type Command, type DesignDocument } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import { summarizeChanges } from "./changes";

function design(): DesignDocument {
    const pages: DesignDocument["pages"] = {};
    for (const [key, page] of Object.entries(BAZAAR_MANIFEST.pages)) pages[key] = page.defaultComposition();
    return {
        schema: 2,
        template: "bazaar",
        theme: BAZAAR_MANIFEST.theme.defaults(),
        site: BAZAAR_MANIFEST.site!.defaultComposition(),
        pages,
    };
}

function apply(doc: DesignDocument, ...commands: Command[]): DesignDocument {
    return commands.reduce((current, command) => {
        const result = applyCommand(current, BAZAAR_MANIFEST, command);
        assert.ok(result.ok, JSON.stringify(command));
        return result.doc;
    }, doc);
}

test("an unchanged draft has nothing to publish", () => {
    const doc = design();
    assert.deepEqual(summarizeChanges(doc, structuredClone(doc), BAZAAR_MANIFEST), { theme: false, pages: [], total: 0 });
});

test("a footer change is listed once, under the site, whichever page it was made on", () => {
    const before = design();
    const after = apply(
        before,
        { op: "move", page: "product", id: "d_footer_seals", zone: "footer", index: 0 },
        { op: "hide", page: "listing", id: "d_footer_promises", device: "mobile", hidden: true },
    );
    const summary = summarizeChanges(before, after, BAZAAR_MANIFEST);
    assert.deepEqual(
        summary.pages.map((page) => page.page),
        ["site"],
    );
    assert.deepEqual(
        summary.pages[0]!.moved.map((section) => section.id),
        ["d_footer_seals"],
    );
    assert.deepEqual(
        summary.pages[0]!.visibility.map((section) => section.id),
        ["d_footer_promises"],
    );
    assert.equal(summary.total, 2);
});

test("one drag is one move, however many sections it shifts", () => {
    const before = design();
    const after = apply(before, { op: "move", page: "home", id: "d_trust_strip", zone: "main", index: 0 });
    const summary = summarizeChanges(before, after, BAZAAR_MANIFEST);
    assert.equal(summary.total, 1);
    assert.deepEqual(
        summary.pages[0]!.moved.map((section) => section.id),
        ["d_trust_strip"],
    );
});

test("adds, deletes, edits and visibility are counted separately", () => {
    const before = design();
    const after = apply(
        before,
        { op: "remove", page: "home", id: "d_brands" },
        { op: "insert", page: "home", zone: "main", index: 2, type: "bazaar.brands", id: "new_brands_1" },
        { op: "hide", page: "home", id: "d_shortcuts", device: "mobile", hidden: true },
        { op: "setting", page: "home", id: "d_top_rated", key: "divider_before", value: "band" },
    );
    const [home] = summarizeChanges(before, after, BAZAAR_MANIFEST).pages;
    assert.deepEqual(
        home!.added.map((s) => s.id),
        ["new_brands_1"],
    );
    assert.deepEqual(
        home!.removed.map((s) => s.id),
        ["d_brands"],
    );
    assert.deepEqual(
        home!.visibility.map((s) => s.id),
        ["d_shortcuts"],
    );
    assert.deepEqual(
        home!.edited.map((s) => s.id),
        ["d_top_rated"],
    );
    assert.deepEqual(home!.moved, []);
});

test("before the first publish the draft is compared with the default layout, theme aside", () => {
    const draft = apply(design(), { op: "move", page: "home", id: "d_trust_strip", zone: "main", index: 0 });
    const summary = summarizeChanges(null, { ...draft, theme: { ...draft.theme, corners: "sharp" } }, BAZAAR_MANIFEST);
    assert.equal(summary.theme, false);
    assert.equal(summary.total, 1);
});

test("a theme change is reported once published", () => {
    const before = design();
    const summary = summarizeChanges(before, { ...before, theme: { ...before.theme, corners: "sharp" } }, BAZAAR_MANIFEST);
    assert.equal(summary.theme, true);
    assert.equal(summary.total, 1);
});
