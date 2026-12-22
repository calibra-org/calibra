import { applyCommand, type DesignDocument } from "@raayti/composer";
import { BAZAAR_MANIFEST } from "@raayti/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import { collectHints, dedupeHints, dismissKey, isUntouched, sectionHintView, warningHint } from "./collect";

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

test("the default home's only hint is the promo tiles' set-up step (a fresh shop has no slides)", () => {
    const hints = collectHints(design(), BAZAAR_MANIFEST, "home", [], new Set());
    assert.deepEqual(
        [...hints.bySection.entries()].map(([id, list]) => [id, list.map((hint) => [hint.id, hint.tone])]),
        [["d_promo_tiles", [["slides_empty", "setup"]]]],
    );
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
    /** The brands' hint plus the empty promo tiles' set-up step. */
    assert.equal(hints.count, hints.page.length + 2);
    /** The untouched 17-section home is not "too long": that tip is for pages grown past 20. */
    assert.deepEqual(
        hints.page.map((hint) => hint.id),
        [],
    );
});

/** A category row inserted from the gallery at the end of the home, as the server sees it after the save. */
function withCategoryRow(doc = design()) {
    const index = doc.pages.home!.zones.main!.length;
    const inserted = applyCommand(doc, BAZAAR_MANIFEST, {
        op: "insert",
        page: "home",
        zone: "main",
        index,
        type: "bazaar.category_rail",
        id: "s_row",
    });
    assert.ok(inserted.ok);
    const warning = { code: "picker_empty" as const, path: ["pages", "home", "zones", "main", index, "settings", "category"] };
    return { doc: inserted.doc, index, warnings: [warning] };
}

test("a fresh empty section is one neutral 'set up' step: the rule and the server warning are one hint", () => {
    const { doc, warnings } = withCategoryRow();
    const hints = collectHints(doc, BAZAAR_MANIFEST, "home", warnings, new Set());
    assert.deepEqual(hints.bySection.get("s_row"), [
        {
            id: "empty_category",
            level: "warning",
            message: "composer.sections.kit.empty.pick_category",
            action: { kind: "open_field", field: "category" },
            field: "category",
            tone: "setup",
        },
    ]);
    /**
     * Plus the trust strip's own "reads best last" tip (the row went in after it) and the empty promo
     * tiles' set-up step.
     */
    assert.equal(hints.count, 3);
});

test("once the merchant touches the section, the same single hint becomes a (calm) warning", () => {
    const { doc, warnings } = withCategoryRow();
    const titled = applyCommand(doc, BAZAAR_MANIFEST, {
        op: "setting",
        page: "home",
        id: "s_row",
        key: "title",
        value: { fa: "موبایل", en: "Phones" },
    });
    assert.ok(titled.ok);
    const list = collectHints(titled.doc, BAZAAR_MANIFEST, "home", warnings, new Set()).bySection.get("s_row");
    assert.deepEqual(
        list?.map((hint) => [hint.id, hint.tone]),
        [["empty_category", "warning"]],
    );
});

test("a text in one language only adds a gentle translate tip after the section's own hint", () => {
    const { doc, warnings } = withCategoryRow();
    const titled = applyCommand(doc, BAZAAR_MANIFEST, {
        op: "setting",
        page: "home",
        id: "s_row",
        key: "title",
        value: { fa: "موبایل" },
    });
    assert.ok(titled.ok);
    const list = collectHints(titled.doc, BAZAAR_MANIFEST, "home", warnings, new Set(), { locales: ["fa", "en"] }).bySection.get(
        "s_row",
    );
    assert.deepEqual(
        list?.map((hint) => [hint.id, hint.tone, hint.action?.kind]),
        [
            ["empty_category", "warning", "open_field"],
            ["translation_missing", "tip", "translate"],
        ],
    );
    /** A Persian-only shop is never nudged to translate. */
    const single = collectHints(titled.doc, BAZAAR_MANIFEST, "home", warnings, new Set()).bySection.get("s_row");
    assert.deepEqual(
        single?.map((hint) => hint.id),
        ["empty_category"],
    );
});

test("untouched means: still exactly what an insert gives, on both devices", () => {
    const { doc } = withCategoryRow();
    const section = doc.pages.home!.zones.main!.at(-1)!;
    assert.equal(isUntouched(section, BAZAAR_MANIFEST), true);
    assert.equal(isUntouched({ ...section, settings: { ...section.settings, sort: "newest" } }, BAZAAR_MANIFEST), true);
    assert.equal(isUntouched({ ...section, settings: { ...section.settings, count: 8 } }, BAZAAR_MANIFEST), false);
    assert.equal(isUntouched({ ...section, hidden: { mobile: true } }, BAZAAR_MANIFEST), false);
    assert.equal(isUntouched({ ...section, type: "bazaar.nope" }, BAZAAR_MANIFEST), false);
});

test("dedupe: one hint per id, per message and per field; a field keeps its most serious hint", () => {
    const items = { kind: "open_field" as const, field: "items" };
    const tip = { id: "few", level: "tip" as const, message: "m.few", action: items };
    const empty = { id: "empty", level: "warning" as const, message: "m.empty", action: items };
    const server = { id: "issue:x:items", level: "warning" as const, message: "m.server", action: items };
    const general = { id: "prefer_first", level: "tip" as const, message: "m.first" };
    const shown = dedupeHints([tip, general, empty, server, { ...general, id: "again" }, empty], false);
    assert.deepEqual(
        shown.map((hint) => [hint.id, hint.tone, hint.field]),
        [
            ["empty", "warning", "items"],
            ["prefer_first", "tip", null],
        ],
    );
    assert.deepEqual(
        dedupeHints([empty], true).map((hint) => hint.tone),
        ["setup"],
    );
});

test("the view: the first non-tip hint is the summary, field hints sit under their field, the rest stay general", () => {
    const shown = dedupeHints(
        [
            { id: "dup", level: "warning", message: "m.dup", action: { kind: "open_field", field: "category" } },
            { id: "first", level: "tip", message: "m.first", action: { kind: "move_first" } },
            { id: "count", level: "tip", message: "m.count", action: { kind: "open_field", field: "count" } },
        ],
        false,
    );
    const view = sectionHintView(shown);
    assert.equal(view.primary?.id, "dup");
    assert.equal(view.tone, "warning");
    assert.deepEqual([...view.byField.keys()], ["count"]);
    assert.deepEqual(
        view.general.map((hint) => hint.id),
        ["first"],
    );
    const tipsOnly = sectionHintView(shown.filter((hint) => hint.tone === "tip"));
    assert.equal(tipsOnly.primary, null);
    assert.equal(tipsOnly.tone, "tip");
    assert.equal(sectionHintView([]).tone, null);
});

test("the same category picked twice points at the second row's category field", () => {
    const first = withCategoryRow();
    const second = applyCommand(first.doc, BAZAAR_MANIFEST, {
        op: "insert",
        page: "home",
        zone: "main",
        index: first.index + 1,
        type: "bazaar.category_rail",
        id: "s_row2",
    });
    assert.ok(second.ok);
    let doc = second.doc;
    for (const id of ["s_row", "s_row2"]) {
        const picked = applyCommand(doc, BAZAAR_MANIFEST, { op: "setting", page: "home", id, key: "category", value: { id: 7 } });
        assert.ok(picked.ok);
        doc = picked.doc;
    }
    const view = sectionHintView(collectHints(doc, BAZAAR_MANIFEST, "home", [], new Set()).bySection.get("s_row2") ?? []);
    assert.equal(view.primary?.id, "duplicate_category");
    assert.equal(view.primary?.field, "category");
});
