import assert from "node:assert/strict";
import { test } from "node:test";

import { type KeyInput, shortcutFor } from "./keys";

const key = (value: string, extra: Partial<KeyInput> = {}): KeyInput => ({
    key: value,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    typing: false,
    ...extra,
});

test("undo and redo on Ctrl and on ⌘, with Ctrl+Y as the Windows redo", () => {
    assert.equal(shortcutFor(key("z", { ctrlKey: true })), "undo");
    assert.equal(shortcutFor(key("z", { metaKey: true })), "undo");
    assert.equal(shortcutFor(key("Z", { metaKey: true, shiftKey: true })), "redo");
    assert.equal(shortcutFor(key("y", { ctrlKey: true })), "redo");
    assert.equal(shortcutFor(key("y", { metaKey: true })), null);
});

test("typing in a field keeps its own keys, except save and Escape", () => {
    assert.equal(shortcutFor(key("z", { ctrlKey: true, typing: true })), null);
    assert.equal(shortcutFor(key("Backspace", { typing: true })), null);
    assert.equal(shortcutFor(key("s", { typing: true })), null);
    assert.equal(shortcutFor(key("s", { ctrlKey: true, typing: true })), "save");
    assert.equal(shortcutFor(key("Escape", { typing: true })), "escape");
});

test("inside the gallery the section keys stay quiet, the editor's own keys still work", () => {
    const inGallery = { inGallery: true };
    assert.equal(shortcutFor(key("Delete", inGallery)), null);
    assert.equal(shortcutFor(key("s", inGallery)), null);
    assert.equal(shortcutFor(key("ArrowDown", { altKey: true, ...inGallery })), null);
    assert.equal(shortcutFor(key("d", { metaKey: true, ...inGallery })), null);
    assert.equal(shortcutFor(key("z", { ctrlKey: true, ...inGallery })), "undo");
    assert.equal(shortcutFor(key("Escape", inGallery)), "escape");
});

test("section keys: Alt+arrows move, Delete removes, S opens settings, ⌘D duplicates, ? helps", () => {
    assert.equal(shortcutFor(key("ArrowUp", { altKey: true })), "move-up");
    assert.equal(shortcutFor(key("ArrowDown", { altKey: true })), "move-down");
    assert.equal(shortcutFor(key("ArrowDown")), null);
    assert.equal(shortcutFor(key("ArrowLeft", { altKey: true })), "move-left");
    assert.equal(shortcutFor(key("ArrowRight", { altKey: true })), "move-right");
    assert.equal(shortcutFor(key("ArrowLeft")), null);
    assert.equal(shortcutFor(key("ArrowLeft", { altKey: true, inGallery: true })), null);
    assert.equal(shortcutFor(key("Delete")), "remove");
    assert.equal(shortcutFor(key("s")), "settings");
    assert.equal(shortcutFor(key("d", { metaKey: true })), "duplicate");
    assert.equal(shortcutFor(key("?", { shiftKey: true })), "help");
});
