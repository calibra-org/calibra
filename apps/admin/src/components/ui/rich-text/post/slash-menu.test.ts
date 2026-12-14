import type { PostDocument } from "@raayti/composer/post";
import type { Editor } from "@tiptap/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import fa from "../../../../../messages/fa.json";
import { postDocument } from "../presets/post";

import { dimmedBlocks, isFocusDimmed } from "./focus-dim";
import {
    canOpenSlash,
    filterSlashItems,
    forgetSlashItems,
    openSlashMenu,
    recentSlashItems,
    rememberSlashItem,
    runSlashItem,
    SLASH_ITEMS,
    type SlashHandlers,
    type SlashItemId,
    slashItemAvailable,
    slashMenuKey,
} from "./slash-menu";
import { slashSections } from "./slash-menu-view";
import { destroyTestEditors, paragraph, pressKey, testEditor, typeText } from "./test-editor";

const LABELS = fa.RichTextEditor.slash.items as Record<SlashItemId, string>;
const label = (id: SlashItemId) => LABELS[id];
const ids = (query: string, recent: SlashItemId[] = []) => filterSlashItems(query, SLASH_ITEMS, label, recent).map((i) => i.id);
const doc = (...content: unknown[]) => ({ type: "doc", content }) as PostDocument;
const NO_ACTIONS = { pickImage: () => undefined };

beforeEach(forgetSlashItems);
afterEach(destroyTestEditors);

describe("filterSlashItems", () => {
    it("lists everything in catalog order for an empty query, the recently used first", () => {
        expect(ids("")).toEqual(SLASH_ITEMS.map((item) => item.id));
        expect(ids("  ", ["table", "h3"]).slice(0, 3)).toEqual(["table", "h3", "paragraph"]);
    });

    it("finds by Persian label and English alias", () => {
        expect(ids("جدول")).toEqual(["table"]);
        expect(ids("table")).toEqual(["table"]);
        expect(ids("h2")[0]).toBe("h2");
        expect(ids("callout")).toEqual(["callout", "warning"]);
    });

    it("folds Arabic letters, ZWNJ and digits the way the shop's search does", () => {
        expect(ids("جداكننده")).toEqual(["divider"]);
        expect(ids("نقلقول")).toEqual(["quote"]);
        expect(ids("تیتر ۳")[0]).toBe("h3");
        expect(ids("تيتر")).toEqual(expect.arrayContaining(["h2", "h3", "h4"]));
    });

    it("ranks a prefix of a name over a prefix of a word inside it over a match anywhere", () => {
        expect(ids("فهرست")).toEqual(["bulletList", "orderedList", "toc"]);
        expect(ids("مطالب")).toEqual(["toc"]);
        expect(ids("شماره")[0]).toBe("orderedList");
        expect(ids("ست")).toEqual(expect.arrayContaining(["bulletList", "toc"]));
    });

    it("needs every word of the query to match", () => {
        expect(ids("فهرست مطالب")).toEqual(["toc"]);
        expect(ids("فهرست جدول")).toEqual([]);
        expect(ids("zzz")).toEqual([]);
    });

    it("remembers the latest picks of the session, most recent first", () => {
        rememberSlashItem("table");
        rememberSlashItem("h2");
        rememberSlashItem("table");
        expect(recentSlashItems()).toEqual(["table", "h2"]);
    });
});

describe("slashSections", () => {
    it("groups an empty query by section after the recent picks, and flattens a search", () => {
        const all = filterSlashItems("", SLASH_ITEMS, label, ["toc"]);
        const sections = slashSections("", all, ["toc"]);
        expect(sections.map((section) => section.key)).toEqual(["recent", "text", "media", "shop", "structure"]);
        expect(sections[4]?.items.map((item) => item.id)).not.toContain("toc");
        expect(slashSections("جدول", filterSlashItems("جدول", SLASH_ITEMS, label), []).map((s) => s.key)).toEqual(["results"]);
        expect(slashSections("zzz", [], [])).toEqual([]);
    });
});

describe("slash menu plugin", () => {
    /** A view stand-in that records the keys the plugin hands it and applies Enter like the real one. */
    function menuView(editor: () => Editor) {
        const keys: string[] = [];
        const handlers: { current: SlashHandlers } = {
            current: {
                hasMatch: (query) => filterSlashItems(query, SLASH_ITEMS, label).length > 0,
                onKey: (key) => {
                    keys.push(key);
                    if (key !== "Enter") return true;
                    const state = slashMenuKey.getState(editor().state);
                    const first = filterSlashItems(state?.query ?? "", SLASH_ITEMS, label)[0];
                    if (state?.active && first !== undefined) runSlashItem(editor(), first.id, state, NO_ACTIONS);
                    return true;
                },
            },
        };
        return { keys, handlers };
    }

    const slash = (editor: Editor) => slashMenuKey.getState(editor.state);

    it("opens on `/` in an empty line and follows the query", () => {
        const editor = testEditor(doc(paragraph()));
        editor.commands.setTextSelection(1);
        typeText(editor, "/جد");
        expect(slash(editor)).toEqual({ active: true, from: 1, query: "جد" });
    });

    it("opens after a space, not after a letter, in code or in a link", () => {
        const editor = testEditor(
            doc(
                paragraph("متن"),
                { type: "codeBlock", content: [{ type: "text", text: "a" }] },
                {
                    type: "paragraph",
                    content: [
                        {
                            type: "text",
                            text: "پیوند",
                            marks: [{ type: "link", attrs: { link: { v: 1, kind: "url", href: "https://a.com" } } }],
                        },
                    ],
                },
            ),
        );
        const { state } = editor;
        expect(canOpenSlash(state, 1)).toBe(false);
        expect(canOpenSlash(state, 4)).toBe(false);
        expect(canOpenSlash(state, 7)).toBe(false);
        expect(canOpenSlash(state, 12)).toBe(false);
        editor.commands.setTextSelection(4);
        typeText(editor, " /");
        expect(slash(editor)?.active).toBe(true);
    });

    it("closes on Esc and keeps the `/`, and on a space-led query", () => {
        const editor = testEditor(doc(paragraph()));
        editor.commands.setTextSelection(1);
        typeText(editor, "/ت");
        expect(pressKey(editor, "Escape")).toBe(true);
        expect(slash(editor)?.active).toBe(false);
        expect(postDocument(editor).content[0]).toEqual(paragraph("/ت"));

        const other = testEditor(doc(paragraph()));
        other.commands.setTextSelection(1);
        typeText(other, "/ ");
        expect(slash(other)?.active).toBe(false);
    });

    it("closes once a query with a space finds nothing, and when the caret leaves", () => {
        const view = {
            current: { hasMatch: (query: string) => filterSlashItems(query, SLASH_ITEMS, label).length > 0, onKey: () => false },
        };
        const editor = testEditor(doc(paragraph(), paragraph("بعد")), { slash: view });
        editor.commands.setTextSelection(1);
        typeText(editor, "/فهرست م");
        expect(slash(editor)?.active).toBe(true);
        typeText(editor, "ز");
        expect(slash(editor)?.active).toBe(false);

        typeText(editor, " /");
        expect(slash(editor)?.active).toBe(true);
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        expect(slash(editor)?.active).toBe(false);
    });

    it("hands ↑ ↓ Enter Tab to the view only while open, and applies the choice in place of the query", () => {
        let instance: Editor | null = null;
        const { keys, handlers } = menuView(() => instance!);
        const editor = testEditor(doc(paragraph()), { slash: handlers });
        instance = editor;
        editor.commands.setTextSelection(1);
        editor.view.focus();
        expect(pressKey(editor, "ArrowDown")).toBe(false);
        typeText(editor, "/جدول");
        expect(pressKey(editor, "ArrowDown")).toBe(true);
        expect(pressKey(editor, "ArrowUp", { shiftKey: true })).toBe(false);
        expect(pressKey(editor, "Enter")).toBe(true);
        expect(keys).toEqual(["ArrowDown", "Enter"]);
        expect(slash(editor)?.active).toBe(false);
        expect(postDocument(editor).content[0]?.type).toBe("table");
        expect(recentSlashItems()).toEqual(["table"]);
    });

    it("keeps the focus in the text from typing the `/` to applying the choice", () => {
        let instance: Editor | null = null;
        const { handlers } = menuView(() => instance!);
        const editor = testEditor(doc(paragraph("متن")), { slash: handlers });
        instance = editor;
        editor.commands.setTextSelection(4);
        editor.view.focus();
        expect(document.activeElement).toBe(editor.view.dom);
        expect(openSlashMenu(editor.view, 0)).toBe(true);
        expect(slash(editor)).toMatchObject({ active: true, query: "" });
        expect(document.activeElement).toBe(editor.view.dom);
        typeText(editor, "h2");
        pressKey(editor, "Enter");
        expect(document.activeElement).toBe(editor.view.dom);
        expect(postDocument(editor).content.slice(0, 2)).toEqual([paragraph("متن"), { type: "heading", attrs: { level: 2 } }]);
    });

    it("opens from the gutter's «+» in an empty line without adding another", () => {
        const editor = testEditor(doc(paragraph("الف"), paragraph()));
        expect(openSlashMenu(editor.view, 5)).toBe(true);
        expect(postDocument(editor).content).toEqual([paragraph("الف"), paragraph("/")]);
        expect(slash(editor)).toEqual({ active: true, from: 6, query: "" });
    });

    it("offers top-level blocks only at the top level, and one table of contents", () => {
        const editor = testEditor(
            doc({ type: "tocMarker" }, { type: "bulletList", content: [{ type: "listItem", content: [paragraph("x")] }] }),
        );
        editor.commands.setTextSelection(4);
        const offered = SLASH_ITEMS.filter((item) => slashItemAvailable(item, editor.state)).map((item) => item.id);
        expect(offered).toEqual(["paragraph", "bulletList", "orderedList"]);
    });
});

describe("focus dimming", () => {
    it("dims every top-level block but the caret's, toggled with Mod+Shift+F", () => {
        const editor = testEditor(doc(paragraph("الف"), paragraph("ب"), paragraph("پ")));
        editor.commands.setTextSelection(5);
        expect(isFocusDimmed(editor.state)).toBe(false);
        expect(pressKey(editor, "f", { ctrlKey: true, shiftKey: true })).toBe(true);
        expect(isFocusDimmed(editor.state)).toBe(true);
        const found = dimmedBlocks(editor.state.doc, editor.state.selection.from).find();
        expect(found.map((decoration) => decoration.from)).toEqual([0, 8]);
        expect(editor.view.dom.querySelectorAll(".is-dimmed")).toHaveLength(2);
        pressKey(editor, "f", { ctrlKey: true, shiftKey: true });
        expect(editor.view.dom.querySelectorAll(".is-dimmed")).toHaveLength(0);
    });
});
