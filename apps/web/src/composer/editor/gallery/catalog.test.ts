import { applyCommand, type DesignDocument } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { test } from "node:test";

import { filterGallery, firstAvailable, galleryFor, searchable, splitGallery } from "./catalog";

function design(): DesignDocument {
    const manifest = BAZAAR_MANIFEST;
    const pages: DesignDocument["pages"] = {};
    for (const [key, page] of Object.entries(manifest.pages)) pages[key] = page.defaultComposition();
    return { schema: 2, template: "bazaar", theme: manifest.theme.defaults(), site: manifest.site!.defaultComposition(), pages };
}

test("offers only what the page and zone accept, grouped by purpose", () => {
    const groups = galleryFor(design(), BAZAAR_MANIFEST, "home", "main", 3);
    const types = groups.flatMap((group) => group.entries.map((entry) => entry.definition.type));
    assert.ok(types.length > 0);
    for (const type of types) assert.ok(BAZAAR_MANIFEST.pages.home!.zones[1]!.accepts.includes(type));
    assert.ok(!types.some((type) => type.startsWith("bazaar.pdp_")));
    const order = groups.map((group) => group.group);
    assert.deepEqual(
        order,
        [...order].sort(
            (a, b) =>
                ["banners", "products", "navigation", "trust", "content"].indexOf(a) -
                ["banners", "products", "navigation", "trust", "content"].indexOf(b),
        ),
    );
});

test("a unique section already on the page is listed with its reason, after the available ones", () => {
    const groups = galleryFor(design(), BAZAAR_MANIFEST, "home", "main", 0);
    const hero = groups.flatMap((group) => group.entries).find((entry) => entry.definition.type === "bazaar.hero");
    assert.ok(hero);
    assert.equal(hero.reason?.key, "composer.reasons.unique");
    for (const group of groups) {
        const firstBlocked = group.entries.findIndex((entry) => entry.reason !== null);
        if (firstBlocked >= 0) assert.ok(group.entries.slice(firstBlocked).every((entry) => entry.reason !== null));
    }
});

test("a removed unique section becomes available again", () => {
    const removed = applyCommand(design(), BAZAAR_MANIFEST, { op: "remove", page: "home", id: "d_brands" });
    assert.ok(removed.ok);
    const brands = galleryFor(removed.doc, BAZAAR_MANIFEST, "home", "main", 0)
        .flatMap((group) => group.entries)
        .find((entry) => entry.definition.type === "bazaar.brands");
    assert.equal(brands?.reason, null);
    assert.equal(firstAvailable(galleryFor(removed.doc, BAZAAR_MANIFEST, "home", "main", 0))?.reason, null);
});

test("locked and unknown zones offer nothing", () => {
    assert.deepEqual(galleryFor(design(), BAZAAR_MANIFEST, "home", "header", 0), []);
    assert.deepEqual(galleryFor(design(), BAZAAR_MANIFEST, "home", "nope", 0), []);
});

test("search matches every word, Arabic letters and ZWNJ included", () => {
    assert.equal(searchable("پیشنهاد‌ها ي ك"), "پیشنهادها ی ک");
    const groups = galleryFor(design(), BAZAAR_MANIFEST, "home", "main", 0);
    const hits = filterGallery(groups, "BEST sell", (definition) =>
        definition.type === "bazaar.best_sellers" ? "Best sellers" : "Other",
    );
    assert.deepEqual(
        hits.flatMap((group) => group.entries.map((entry) => entry.definition.type)),
        ["bazaar.best_sellers"],
    );
    assert.equal(filterGallery(groups, "   ", () => "").length, groups.length);
});

test("the sidebar lists what fits here by group, and keeps what does not apart with its reason", () => {
    const groups = galleryFor(design(), BAZAAR_MANIFEST, "home", "main", 0);
    const { available, unavailable } = splitGallery(groups);
    assert.ok(available.length > 0);
    assert.ok(available.every((group) => group.entries.length > 0 && group.entries.every((entry) => entry.reason === null)));
    assert.ok(unavailable.length > 0 && unavailable.every((entry) => entry.reason !== null));
    assert.ok(unavailable.some((entry) => entry.definition.type === "bazaar.hero"));
    assert.equal(
        available.reduce((sum, group) => sum + group.entries.length, 0) + unavailable.length,
        groups.reduce((sum, group) => sum + group.entries.length, 0),
    );
    assert.deepEqual(splitGallery([]), { available: [], unavailable: [] });
});
