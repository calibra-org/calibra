import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { fieldClasses, pressable } from "#/templates/bazaar/ui/styles";

import { parseScrollMemory, rememberScroll, restoreStep, SCROLL_MEMORY_LIMIT, scrollKey } from "./scroll-memory";
import { isUnder, scrollBehavior, tabAriaCurrent, tabTapAction } from "./tab-tap";
import { EDGE_GESTURE_ZONE, edgeSafeWatchDrag, keyboardInset, startsAtScreenEdge, touchStartX } from "./touch";

describe("startsAtScreenEdge", () => {
    it("is true inside either side's edge strip and false between them", () => {
        assert.equal(startsAtScreenEdge(0, 400), true);
        assert.equal(startsAtScreenEdge(EDGE_GESTURE_ZONE - 1, 400), true);
        assert.equal(startsAtScreenEdge(EDGE_GESTURE_ZONE, 400), false);
        assert.equal(startsAtScreenEdge(200, 400), false);
        assert.equal(startsAtScreenEdge(400 - EDGE_GESTURE_ZONE, 400), false);
        assert.equal(startsAtScreenEdge(400 - EDGE_GESTURE_ZONE + 1, 400), true);
    });
    it("never claims an edge for a broken measurement", () => {
        assert.equal(startsAtScreenEdge(Number.NaN, 400), false);
        assert.equal(startsAtScreenEdge(5, 0), false);
    });
});

describe("touchStartX", () => {
    it("reads the first touch, a touch/pen pointer, and ignores the mouse", () => {
        assert.equal(touchStartX({ touches: [{ clientX: 12 }] }), 12);
        assert.equal(touchStartX({ pointerType: "touch", clientX: 30 }), 30);
        assert.equal(touchStartX({ pointerType: "mouse", clientX: 3 }), null);
        assert.equal(touchStartX({ touches: [] }), null);
    });
});

describe("edgeSafeWatchDrag", () => {
    it("refuses an edge-start touch, allows the middle and the mouse, and honours the extra condition", () => {
        const previous = globalThis.window;
        Object.assign(globalThis, { window: { innerWidth: 400 } });
        try {
            const watch = edgeSafeWatchDrag();
            const touch = (x: number) => ({ touches: [{ clientX: x }] }) as unknown as TouchEvent;
            assert.equal(watch(null, touch(4)), false);
            assert.equal(watch(null, touch(398)), false);
            assert.equal(watch(null, touch(200)), true);
            assert.equal(watch(null, { clientX: 2 } as MouseEvent), true);
            assert.equal(edgeSafeWatchDrag(() => false)(null, touch(200)), false);
        } finally {
            Object.assign(globalThis, { window: previous });
        }
    });
});

describe("keyboardInset", () => {
    it("is the overlap below the visual viewport, ignoring URL-bar sized jitter", () => {
        assert.equal(keyboardInset(800, 500, 0), 300);
        assert.equal(keyboardInset(800, 500, 100), 200);
        assert.equal(keyboardInset(800, 780, 0), 0);
        assert.equal(keyboardInset(800, 800, 0), 0);
        assert.equal(keyboardInset(800, 900, 0), 0);
    });
});

describe("scroll memory", () => {
    it("keys by path, query and hash", () => {
        assert.equal(scrollKey({ pathname: "/products", search: "?sort=new" }), "/products?sort=new");
        assert.equal(scrollKey({ pathname: "/blog/x", search: "", hash: "#pick-2" }), "/blog/x#pick-2");
    });
    it("moves an updated key to the newest end and caps the size", () => {
        const one = rememberScroll(
            [
                ["/a", 10],
                ["/b", 20],
            ],
            "/a",
            30.4,
        );
        assert.deepEqual(one, [
            ["/b", 20],
            ["/a", 30],
        ]);
        const many = Array.from({ length: SCROLL_MEMORY_LIMIT }, (_, i) => [`/p${i}`, i] as [string, number]);
        const capped = rememberScroll(many, "/new", 5);
        assert.equal(capped.length, SCROLL_MEMORY_LIMIT);
        assert.deepEqual(capped.at(-1), ["/new", 5]);
        assert.equal(capped[0]![0], "/p1");
        assert.deepEqual(rememberScroll([], "/neg", -40), [["/neg", 0]]);
    });
    it("parses stored JSON defensively", () => {
        assert.deepEqual(parseScrollMemory('[["/a",1],["/b","x"],[3,4]]'), [["/a", 1]]);
        assert.deepEqual(parseScrollMemory("{"), []);
        assert.deepEqual(parseScrollMemory(null), []);
        assert.deepEqual(parseScrollMemory('{"a":1}'), []);
    });
    it("waits for the page to grow, scrolls once it can, and stops when there", () => {
        assert.equal(restoreStep(3000, 0, 1200), "wait");
        assert.equal(restoreStep(3000, 0, 3000), "scroll");
        assert.equal(restoreStep(3000, 2999.5, 5000), "done");
        assert.equal(restoreStep(0, 400, 5000), "scroll");
    });
});

describe("tab taps", () => {
    it("scrolls to the top only for the active tab at its root", () => {
        assert.equal(tabTapAction({ active: true, atRoot: true }), "scroll-top");
        assert.equal(tabTapAction({ active: true, atRoot: false }), "navigate");
        assert.equal(tabTapAction({ active: false, atRoot: false }), "navigate");
    });
    it("marks the root page as the page and a deeper page's tab as its section", () => {
        assert.equal(tabAriaCurrent({ active: true, atRoot: true }), "page");
        assert.equal(tabAriaCurrent({ active: true, atRoot: false }), "true");
        assert.equal(tabAriaCurrent({ active: false, atRoot: false }), undefined);
    });
    it("matches a section by path segments, and home only exactly", () => {
        assert.equal(isUnder("/account/orders", "/account"), true);
        assert.equal(isUnder("/accounts", "/account"), false);
        assert.equal(isUnder("/", "/"), true);
        assert.equal(isUnder("/cart", "/"), false);
    });
    it("scrolls instantly under reduced motion", () => {
        assert.equal(scrollBehavior(true), "auto");
        assert.equal(scrollBehavior(false), "smooth");
    });
});

describe("field and press recipes", () => {
    it("form fields use the 16px-on-touch text size, never a smaller one", () => {
        const classes = fieldClasses().split(/\s+/);
        assert.ok(classes.includes("text-field"));
        for (const small of ["text-body", "text-body-sm", "text-caption", "text-xs", "text-sm"]) {
            assert.ok(!classes.includes(small), small);
        }
        assert.ok(fieldClasses({ className: "h-11" }).split(/\s+/).includes("text-field"));
    });
    it("`text-field` is 16px by default and only shrinks under a precise pointer", () => {
        const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
        const rule = /@utility text-field \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
        assert.match(rule, /^\s*font-size: 1rem;/m);
        assert.match(rule, /@media \(pointer: fine\) \{\s*font-size: var\(--text-body\);/);
    });
    it("every press recipe resolves to a styles.css utility", () => {
        const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
        for (const kind of ["control", "card", "row"] as const) {
            assert.match(css, new RegExp(`@utility ${pressable(kind)} \\{`));
        }
    });
});
