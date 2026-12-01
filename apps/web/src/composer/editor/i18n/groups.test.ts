import { applyText, defaultDesign, type SectionInstance } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import { translationGroups, translationProgress, waitingTexts } from "./groups";

const manifest = BAZAAR_MANIFEST;

const footer = (): SectionInstance[] => structuredClone(defaultDesign(manifest).site!.zones.footer!);

test("groups: only sections with something to translate, in order", () => {
    const sections = footer();
    const groups = translationGroups(manifest, sections);
    assert.ok(groups.length > 0);
    assert.ok(groups.every((group) => group.texts.length > 0));
    const order = sections.map((section) => section.id);
    const ids = groups.map((group) => group.section.id);
    assert.deepEqual(
        ids,
        order.filter((id) => ids.includes(id)),
    );
});

test("progress: a text written in the source but not the target waits", () => {
    const links = footer().find((section) => section.type === "bazaar.footer_links")!;
    const [group] = translationGroups(manifest, [links]);
    const before = translationProgress(group!.texts, "fa", "en");
    assert.equal(before.total, group!.texts.length);

    const title = group!.texts.find((text) => text.part === "column_title")!;
    const cleared = applyText(links.settings, title, "en", "");
    const [after] = translationGroups(manifest, [{ ...links, settings: { ...links.settings, [title.field]: cleared } }]);
    assert.equal(waitingTexts(after!.texts, "fa", "en").length, waitingTexts(group!.texts, "fa", "en").length + 1);
    assert.equal(translationProgress(after!.texts, "fa", "en").done, before.done - 1);
});

test("progress: a text with nothing in the source counts as done", () => {
    const about: SectionInstance = {
        id: "s_about_1",
        type: "bazaar.footer_about",
        v: 1,
        settings: { title: { fa: "", en: "About us" } },
    };
    const [group] = translationGroups(manifest, [about]);
    assert.deepEqual(translationProgress(group!.texts, "fa", "en"), { done: group!.texts.length, total: group!.texts.length });
    assert.equal(waitingTexts(group!.texts, "en", "fa").length, 1);
});
