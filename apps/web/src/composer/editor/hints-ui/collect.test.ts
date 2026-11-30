import { applyCommand, type DesignDocument } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import { collectHints, dismissKey, warningHint } from "./collect";

function design(): DesignDocument {
    const pages: DesignDocument["pages"] = {};
    for (const [key, page] of Object.entries(BAZAAR_MANIFEST.pages)) pages[key] = page.defaultComposition();
    return { schema: 1, template: "bazaar", theme: BAZAAR_MANIFEST.theme.defaults(), pages };
}

test("the default home has no section hints", () => {
    const hints = collectHints(design(), BAZAAR_MANIFEST, "home", [], new Set());
    assert.equal(hints.bySection.size, 0);
});

test("a hero moved down gets the 'works best first' tip with its fix, until dismissed", () => {
    const moved = applyCommand(design(), BAZAAR_MANIFEST, { op: "move", page: "home", id: "d_hero", zone: "main", index: 4 });
    assert.ok(moved.ok);
    const hints = collectHints(moved.doc, BAZAAR_MANIFEST, "home", [], new Set());
    const hero = hints.bySection.get("d_hero");
    assert.equal(hero?.[0]?.id, "prefer_first");
    assert.deepEqual(hero?.[0]?.action, { kind: "move_first" });
    const dismissed = collectHints(moved.doc, BAZAAR_MANIFEST, "home", [], new Set([dismissKey("d_hero", "prefer_first")]));
    assert.equal(dismissed.bySection.get("d_hero"), undefined);
});

test("server warnings land on their section with an 'open the field' fix, warnings before tips", () => {
    const doc = design();
    const mapped = warningHint(
        { code: "picker_empty", path: ["pages", "home", "zones", "main", 2, "settings", "collection"] },
        doc,
        "home",
    );
    assert.equal(mapped?.sectionId, "d_shortcuts");
    assert.equal(mapped?.hint.message, "composer.editor.issues.picker_empty");
    assert.deepEqual(mapped?.hint.action, { kind: "open_field", field: "collection" });
    assert.equal(warningHint({ code: "picker_empty", path: ["pages", "product", "zones", "details", 0] }, doc, "home"), null);
    assert.equal(warningHint({ code: "hidden_everywhere", path: ["pages", "home", "zones", "main", 0] }, doc, "home"), null);
});

test("hidden everywhere is reported once, by the rule", () => {
    const hidden = applyCommand(design(), BAZAAR_MANIFEST, {
        op: "hide",
        page: "home",
        id: "d_brands",
        device: "both",
        hidden: true,
    });
    assert.ok(hidden.ok);
    const index = hidden.doc.pages.home!.zones.main!.findIndex((s) => s.id === "d_brands");
    const hints = collectHints(
        hidden.doc,
        BAZAAR_MANIFEST,
        "home",
        [{ code: "hidden_everywhere", path: ["pages", "home", "zones", "main", index] }],
        new Set(),
    );
    assert.equal(hints.bySection.get("d_brands")?.length, 1);
    assert.equal(hints.count, hints.page.length + 1);
    /** The untouched 17-section home is not "too long": that tip is for pages grown past 20. */
    assert.deepEqual(
        hints.page.map((hint) => hint.id),
        [],
    );
});
