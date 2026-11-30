import type { SectionInstance } from "@calibra/composer";
import assert from "node:assert/strict";
import { test } from "node:test";

import { pdpNavEntries } from "./nav";

const s = (type: string, hidden?: SectionInstance["hidden"]): SectionInstance => ({
    id: `id_${type}`,
    type: `bazaar.${type}`,
    v: 1,
    settings: {},
    ...(hidden ? { hidden } : {}),
});
const all = { description: true, specs: true };

test("the default details order gives the classic tabs", () => {
    const entries = pdpNavEntries([s("pdp_description"), s("pdp_specs"), s("pdp_reviews")], all);
    assert.deepEqual(
        entries.map((e) => e.anchor),
        ["intro", "specs", "reviews"],
    );
    assert.ok(entries.every((e) => e.hideOn === null));
});

test("tabs follow the merchant's order and skip other blocks", () => {
    const entries = pdpNavEntries([s("pdp_reviews"), s("pdp_note"), s("pdp_specs"), s("pdp_badges"), s("pdp_description")], all);
    assert.deepEqual(
        entries.map((e) => e.anchor),
        ["reviews", "specs", "intro"],
    );
});

test("a block with nothing to show or hidden everywhere has no tab; reviews always do", () => {
    const entries = pdpNavEntries([s("pdp_description"), s("pdp_specs", { mobile: true, desktop: true }), s("pdp_reviews")], {
        description: false,
        specs: true,
    });
    assert.deepEqual(
        entries.map((e) => e.anchor),
        ["reviews"],
    );
});

test("a block hidden on one device hides its tab there only", () => {
    const entries = pdpNavEntries(
        [s("pdp_description", { mobile: true }), s("pdp_specs", { desktop: true }), s("pdp_reviews")],
        all,
    );
    assert.deepEqual(
        entries.map((e) => e.hideOn),
        ["mobile", "desktop", null],
    );
});
