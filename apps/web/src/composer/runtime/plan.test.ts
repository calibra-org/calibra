import type { SectionInstance } from "@calibra/composer";
import assert from "node:assert/strict";
import { test } from "node:test";

import { renderPlan } from "./plan";

const s = (id: string, type: string, hidden?: SectionInstance["hidden"]): SectionInstance => ({
    id,
    type,
    v: 1,
    settings: {},
    hidden,
});
const known = (type: string) => type !== "x.unknown";

test("awaits the first N visible sections and streams the rest", () => {
    const plan = renderPlan([s("a1", "x.a"), s("b1", "x.b"), s("c1", "x.c"), s("d1", "x.d")], { eager: 2, edit: false, known });
    assert.deepEqual(
        plan.map((p) => [p.section.id, p.eager]),
        [
            ["a1", true],
            ["b1", true],
            ["c1", false],
            ["d1", false],
        ],
    );
});

test("skips unknown types and sections hidden everywhere (shoppers), keeps them for the editor", () => {
    const sections = [s("a1", "x.unknown"), s("b1", "x.b", { mobile: true, desktop: true }), s("c1", "x.c", { mobile: true })];
    const shopper = renderPlan(sections, { eager: 1, edit: false, known });
    assert.deepEqual(
        shopper.map((p) => [p.section.id, p.eager, p.hideMobile, p.hideDesktop]),
        [["c1", true, true, false]],
    );
    const editor = renderPlan(sections, { eager: 1, edit: true, known });
    assert.deepEqual(
        editor.map((p) => p.section.id),
        ["b1", "c1"],
    );
});

test("numbers sections of the same type", () => {
    const plan = renderPlan([s("p1", "x.pair"), s("a1", "x.a"), s("p2", "x.pair")], { eager: 0, edit: false, known });
    assert.deepEqual(
        plan.map((p) => [p.section.id, p.ordinal]),
        [
            ["p1", 0],
            ["a1", 0],
            ["p2", 1],
        ],
    );
});
