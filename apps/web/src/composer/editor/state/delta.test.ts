import { applyCommand, type Command, type DesignDocument, type PageComposition } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import { frameDelta, fullPatch, same, share } from "./delta";

function design(): DesignDocument {
    const pages: Record<string, PageComposition> = {};
    for (const [key, page] of Object.entries(BAZAAR_MANIFEST.pages)) pages[key] = page.defaultComposition();
    return {
        schema: 2,
        template: "bazaar",
        theme: BAZAAR_MANIFEST.theme.defaults(),
        site: BAZAAR_MANIFEST.site!.defaultComposition(),
        pages,
    };
}

function run(doc: DesignDocument, command: Command): DesignDocument {
    const result = applyCommand(doc, BAZAAR_MANIFEST, command);
    if (!result.ok) throw new Error(`refused: ${JSON.stringify(result.reason)}`);
    return result.doc;
}

const main = (doc: DesignDocument) => doc.pages.home!.zones.main!;

/** The first home section with an inline text field and one with a non-text setting. */
function fields() {
    const base = design();
    for (const section of main(base)) {
        const settings = BAZAAR_MANIFEST.sections[section.type]?.settings ?? [];
        const text = settings.find((field) => field.kind === "text" && !field.hidden);
        const other = settings.find((field) => field.kind === "toggle");
        if (text && other) return { base, section, text: text.key, other };
    }
    throw new Error("no section with both a text and a toggle setting");
}

test("typing a text is a text patch, no server render", () => {
    const { base, section, text } = fields();
    const next = run(base, { op: "setting", page: "home", id: section.id, key: text, value: { fa: "عنوان تازه" } });
    const delta = frameDelta(base, next, "home", BAZAAR_MANIFEST);
    assert.equal(delta.render, false);
    assert.deepEqual(delta.patch, { texts: [{ key: `${section.id}:${text}`, value: { fa: "عنوان تازه" } }] });
});

test("clearing a text renders (the template's own copy shows then)", () => {
    const { base, section, text } = fields();
    const typed = run(base, { op: "setting", page: "home", id: section.id, key: text, value: { fa: "x" } });
    const cleared = run(typed, { op: "setting", page: "home", id: section.id, key: text, value: null });
    assert.equal(frameDelta(typed, cleared, "home", BAZAAR_MANIFEST).render, true);
});

test("a non-text setting renders", () => {
    const { base, section, other } = fields();
    const value = !(section.settings[other.key] ?? other.default);
    const next = run(base, { op: "setting", page: "home", id: section.id, key: other.key, value });
    assert.equal(frameDelta(base, next, "home", BAZAAR_MANIFEST).render, true);
});

test("hiding is a visibility patch, no render", () => {
    const base = design();
    const id = main(base)[2]!.id;
    const next = run(base, { op: "hide", page: "home", id, device: "mobile", hidden: true });
    const delta = frameDelta(base, next, "home", BAZAAR_MANIFEST);
    assert.equal(delta.render, false);
    assert.deepEqual(delta.patch, { hidden: [{ id, mobile: true, desktop: false }] });
});

test("moving a middle section of a unique type is an order patch; moving the first renders", () => {
    const base = design();
    const sections = main(base);
    const index = sections.findIndex(
        (section, i) => i >= 2 && i < sections.length - 1 && sections.filter((s) => s.type === section.type).length === 1,
    );
    const id = sections[index]!.id;
    const next = run(base, { op: "move", page: "home", id, zone: "main", index: index + 1 });
    const delta = frameDelta(base, next, "home", BAZAAR_MANIFEST);
    assert.equal(delta.render, false);
    assert.deepEqual(
        delta.patch.orders?.[0]?.ids,
        main(next).map((section) => section.id),
    );
    const first = run(base, { op: "move", page: "home", id: sections[0]!.id, zone: "main", index: 1 });
    assert.equal(frameDelta(base, first, "home", BAZAAR_MANIFEST).render, true);
});

test("an inserted section renders; undoing it back is a plain order patch", () => {
    const base = design();
    const type = BAZAAR_MANIFEST.pages
        .home!.zones.find((zone) => zone.key === "main")!
        .accepts.find(
            (key) => applyCommand(base, BAZAAR_MANIFEST, { op: "insert", page: "home", zone: "main", index: 3, type: key }).ok,
        )!;
    const next = run(base, { op: "insert", page: "home", zone: "main", index: 3, type });
    assert.equal(frameDelta(base, next, "home", BAZAAR_MANIFEST).render, true);
    assert.equal(frameDelta(next, base, "home", BAZAAR_MANIFEST).patch.orders?.length, 1);
});

test("a theme colour needs no render; the shop name does", () => {
    const base = design();
    const coloured = { ...base, theme: { ...base.theme, brand_color: "#ff0000" } };
    assert.equal(frameDelta(base, coloured, "home", BAZAAR_MANIFEST).render, false);
    const renamed = { ...base, theme: { ...base.theme, identity: { ...base.theme.identity, name: "Volta" } } };
    assert.equal(frameDelta(base, renamed, "home", BAZAAR_MANIFEST).render, true);
});

test("share keeps every reference the server did not change", () => {
    const base = design();
    const copy = JSON.parse(JSON.stringify(base)) as DesignDocument;
    assert.equal(share(base, copy), base);
    const changed = JSON.parse(JSON.stringify(base)) as DesignDocument;
    changed.pages.home!.zones.main![1]!.settings = { ...changed.pages.home!.zones.main![1]!.settings, extra: 1 };
    const shared = share(base, changed);
    assert.notEqual(shared, base);
    assert.equal(shared.theme, base.theme);
    assert.equal(main(shared)[0], main(base)[0]);
    assert.notEqual(main(shared)[1], main(base)[1]);
    assert.ok(same(shared, changed));
});

test("the full patch lists every zone's order and every section's visibility, the site-wide footer included", () => {
    const base = design();
    const patch = fullPatch(base, "home", BAZAAR_MANIFEST);
    assert.deepEqual(
        patch.orders?.find((order) => order.zone === "main")?.ids,
        main(base).map((section) => section.id),
    );
    const footer = base.site.zones.footer!;
    assert.deepEqual(
        patch.orders?.find((order) => order.zone === "footer")?.ids,
        footer.map((section) => section.id),
    );
    assert.equal(patch.hidden?.length, main(base).length + footer.length);
});

test("a footer move is a plain order patch on whatever page is open", () => {
    const base = design();
    const footer = base.site.zones.footer!;
    const moved = { ...base, site: { ...base.site, zones: { footer: [...footer].reverse() } } };
    const delta = frameDelta(base, moved, "product", BAZAAR_MANIFEST);
    assert.deepEqual(delta.patch.orders, [{ zone: "footer", ids: [...footer].reverse().map((section) => section.id) }]);
});

test("flipping a section's width is an attribute patch, no server render", () => {
    const base = design();
    const hero = main(base)[0]!;
    assert.equal(hero.type, "bazaar.hero");
    const full = run(base, { op: "setting", page: "home", id: hero.id, key: "width", value: "full" });
    const delta = frameDelta(base, full, "home", BAZAAR_MANIFEST);
    assert.equal(delta.render, false);
    assert.deepEqual(delta.patch, { attrs: [{ id: hero.id, key: "width", value: "full" }] });
    const back = run(full, { op: "setting", page: "home", id: hero.id, key: "width", value: "contained" });
    assert.deepEqual(frameDelta(full, back, "home", BAZAAR_MANIFEST).patch, {
        attrs: [{ id: hero.id, key: "width", value: "contained" }],
    });
});

test("the full patch carries every mirrored setting, a missing one as its default", () => {
    const base = design();
    const hero = main(base)[0]!;
    delete hero.settings.width;
    const patch = fullPatch(base, "home", BAZAAR_MANIFEST);
    assert.deepEqual(patch.attrs, [{ id: hero.id, key: "width", value: "contained" }]);
});
