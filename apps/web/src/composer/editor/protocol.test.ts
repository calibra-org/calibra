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
    assert.deepEqual(parseShellMessage(envelope({ kind: "order", zone: "main", ids: ["a", "b"] })), {
        kind: "order",
        zone: "main",
        ids: ["a", "b"],
    });
});

test("ignores anything else", () => {
    assert.equal(parseFrameMessage({ kind: "select", id: "x" }), null);
    assert.equal(parseFrameMessage(envelope({ kind: "select", id: 3 })), null);
    assert.equal(parseFrameMessage(envelope({ kind: "eval", code: "alert(1)" })), null);
    assert.equal(parseShellMessage(envelope({ kind: "theme", css: 1 })), null);
    assert.equal(parseShellMessage(envelope({ kind: "hidden", id: "a", device: "tv", hidden: true })), null);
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
