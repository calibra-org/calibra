import assert from "node:assert/strict";
import { test } from "node:test";

import { envelope, parseFrameMessage, parseShellMessage } from "./protocol";

test("accepts well-formed messages in the channel envelope", () => {
    const rect = { id: "d_hero", zone: "main", top: 0, left: 0, width: 10, height: 10 };
    assert.deepEqual(parseFrameMessage(envelope({ kind: "ready", page: "home", locale: "fa", sections: [rect] })), {
        kind: "ready",
        page: "home",
        locale: "fa",
        sections: [rect],
    });
    const patch = {
        orders: [{ zone: "main", ids: ["a", "b"] }],
        hidden: [{ id: "a", mobile: true, desktop: false }],
        texts: [
            { key: "a:title", value: { fa: "سلام", en: "Hi" } },
            { key: "b:title", value: null },
        ],
    };
    assert.deepEqual(parseShellMessage(envelope({ kind: "patch", patch })), { kind: "patch", patch });
    assert.deepEqual(parseFrameMessage(envelope({ kind: "stale" })), { kind: "stale" });
});

test("a patch's mirrored settings need a safe key and a string value", () => {
    const attrs = [{ id: "d_hero", key: "width", value: "full" }];
    assert.deepEqual(parseShellMessage(envelope({ kind: "patch", patch: { attrs } })), { kind: "patch", patch: { attrs } });
    for (const bad of [
        { id: "d_hero", key: "width", value: 1 },
        { id: "d_hero", key: 'x"] *{color:red', value: "full" },
        { id: "d_hero", key: "Width", value: "full" },
        { id: 3, key: "width", value: "full" },
    ]) {
        assert.equal(parseShellMessage(envelope({ kind: "patch", patch: { attrs: [bad] } })), null);
    }
});

test("ignores anything else", () => {
    assert.equal(parseFrameMessage({ kind: "select", id: "x" }), null);
    assert.equal(parseFrameMessage(envelope({ kind: "select", id: 3 })), null);
    assert.equal(parseFrameMessage(envelope({ kind: "eval", code: "alert(1)" })), null);
    assert.equal(parseShellMessage(envelope({ kind: "theme", css: 1 })), null);
    assert.deepEqual(parseShellMessage(envelope({ kind: "scroll-to", id: "a", seam: "after" })), {
        kind: "scroll-to",
        id: "a",
        seam: "after",
    });
    assert.equal(parseShellMessage(envelope({ kind: "scroll-to", id: "a", seam: "middle" })), null);
    assert.equal(
        parseShellMessage(envelope({ kind: "patch", patch: { hidden: [{ id: "a", mobile: "yes", desktop: false }] } })),
        null,
    );
    assert.equal(parseShellMessage(envelope({ kind: "patch", patch: { orders: [{ zone: "main", ids: [1] }] } })), null);
    assert.equal(parseShellMessage(envelope({ kind: "patch", patch: { texts: [{ key: "a:t", value: { fa: 3 } }] } })), null);
    assert.equal(
        parseFrameMessage(envelope({ kind: "locked", locked: [{ zone: "aside", top: 0, left: 0, width: 1, height: 1 }] })),
        null,
    );
    assert.equal(parseShellMessage("refresh"), null);
});

test("the slide message carries a section id and a non-negative whole index", () => {
    assert.deepEqual(parseShellMessage(envelope({ kind: "slide", id: "d_hero", index: 2 })), {
        kind: "slide",
        id: "d_hero",
        index: 2,
    });
    assert.equal(parseShellMessage(envelope({ kind: "slide", id: "d_hero", index: -1 })), null);
    assert.equal(parseShellMessage(envelope({ kind: "slide", id: "d_hero", index: 1.5 })), null);
    assert.equal(parseShellMessage(envelope({ kind: "slide", id: 3, index: 0 })), null);
});
