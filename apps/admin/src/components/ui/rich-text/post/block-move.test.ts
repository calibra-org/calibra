import type { PostDocument } from "@raayti/composer/post";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";

import { postDocument } from "../presets/post";

import { deleteBlock, duplicateBlock, moveBlock, topBlockAt, turnInto, turnIntoTargets } from "./block-move";
import { destroyTestEditors, paragraph, pressKey, testEditor } from "./test-editor";

afterEach(destroyTestEditors);

const doc = (...content: unknown[]) => ({ type: "doc", content }) as PostDocument;

/** The top-level blocks' text (atoms by their type), for compact assertions. */
function outline(editor: Editor): string[] {
    const out: string[] = [];
    editor.state.doc.forEach((child) => out.push(child.isAtom ? `[${child.type.name}]` : child.textContent));
    return out;
}

/** Puts the caret at `offset` inside the text of top-level block `index`. */
function caretIn(editor: Editor, index: number, offset = 0): void {
    const block = topBlockAt(editor.state.doc, Number.MAX_SAFE_INTEGER);
    let pos = 0;
    for (let i = 0; i < index; i += 1) pos += editor.state.doc.child(i).nodeSize;
    expect(block).not.toBeNull();
    const tr = editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(pos + 1 + offset)));
    editor.view.dispatch(tr);
}

const run = (editor: Editor, command: ReturnType<typeof moveBlock>) => command(editor.state, editor.view.dispatch);

describe("topBlockAt", () => {
    it("finds the top-level block around a position, nested or not", () => {
        const editor = testEditor(
            doc(paragraph("یک"), {
                type: "bulletList",
                content: [{ type: "listItem", content: [paragraph("دو")] }],
            }),
        );
        const first = topBlockAt(editor.state.doc, 2);
        expect(first?.index).toBe(0);
        expect(first?.pos).toBe(0);
        const inList = topBlockAt(editor.state.doc, 8);
        expect(inList?.node.type.name).toBe("bulletList");
        expect(inList?.pos).toBe(4);
        expect(topBlockAt(editor.state.doc, editor.state.doc.content.size)?.index).toBe(1);
    });
});

describe("moveBlock", () => {
    it("swaps the caret's block with the one above and keeps the caret in the moved text", () => {
        const editor = testEditor(doc(paragraph("الف"), paragraph("ب"), paragraph("پ")));
        caretIn(editor, 2, 1);
        expect(run(editor, moveBlock("up"))).toBe(true);
        expect(outline(editor)).toEqual(["الف", "پ", "ب"]);
        const { $from } = editor.state.selection;
        expect($from.parent.textContent).toBe("پ");
        expect($from.parentOffset).toBe(1);
    });

    it("moves down and refuses at the document's edges", () => {
        const editor = testEditor(doc(paragraph("الف"), paragraph("ب")));
        caretIn(editor, 0);
        expect(run(editor, moveBlock("up"))).toBe(false);
        expect(run(editor, moveBlock("down"))).toBe(true);
        expect(outline(editor)).toEqual(["ب", "الف"]);
        expect(run(editor, moveBlock("down"))).toBe(false);
        expect(editor.state.selection.$from.parent.textContent).toBe("الف");
    });

    it("moves a selected atom and keeps it selected", () => {
        const editor = testEditor(doc(paragraph("الف"), { type: "horizontalRule" }, paragraph("ب")));
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 5)));
        expect(run(editor, moveBlock("up"))).toBe(true);
        expect(outline(editor)).toEqual(["[horizontalRule]", "الف", "ب"]);
        const { selection } = editor.state;
        expect(selection instanceof NodeSelection && selection.node.type.name).toBe("horizontalRule");
    });

    it("moves the block at a given position (the block menu) and selects it", () => {
        const editor = testEditor(doc(paragraph("الف"), paragraph("ب"), paragraph("پ")));
        caretIn(editor, 0);
        expect(run(editor, moveBlock("down", 5))).toBe(true);
        expect(outline(editor)).toEqual(["الف", "پ", "ب"]);
        expect(editor.state.selection.$from.parent.textContent).toBe("ب");
    });

    it("moves a whole list from inside one of its items", () => {
        const editor = testEditor(
            doc(paragraph("الف"), { type: "bulletList", content: [{ type: "listItem", content: [paragraph("مورد")] }] }),
        );
        editor.commands.setTextSelection(8);
        expect(run(editor, moveBlock("up"))).toBe(true);
        expect(editor.state.doc.child(0).type.name).toBe("bulletList");
        expect(editor.state.selection.$from.parent.textContent).toBe("مورد");
    });

    it("answers Alt+Shift+↑ / ↓ from the key map", () => {
        const editor = testEditor(doc(paragraph("الف"), paragraph("ب")));
        caretIn(editor, 1);
        expect(pressKey(editor, "ArrowUp", { altKey: true, shiftKey: true })).toBe(true);
        expect(outline(editor)).toEqual(["ب", "الف"]);
        expect(pressKey(editor, "ArrowDown", { altKey: true, shiftKey: true })).toBe(true);
        expect(outline(editor)).toEqual(["الف", "ب"]);
    });

    it("hands Mod+/ to the block menu", () => {
        let opened = 0;
        const editor = testEditor(doc(paragraph("الف")), {
            postKeys: {
                blockMenu: () => {
                    opened += 1;
                    return true;
                },
            },
        });
        expect(pressKey(editor, "/", { ctrlKey: true })).toBe(true);
        expect(opened).toBe(1);
    });
});

describe("duplicateBlock and deleteBlock", () => {
    it("inserts a copy after the block and selects it", () => {
        const editor = testEditor(doc(paragraph("الف"), paragraph("ب")));
        caretIn(editor, 0);
        expect(run(editor, duplicateBlock())).toBe(true);
        expect(outline(editor)).toEqual(["الف", "الف", "ب"]);
        expect(topBlockAt(editor.state.doc, editor.state.selection.from)?.index).toBe(1);
    });

    it("never copies the table of contents", () => {
        const editor = testEditor(doc({ type: "tocMarker" }, paragraph("الف")));
        expect(run(editor, duplicateBlock(0))).toBe(false);
    });

    it("removes a block, and leaves an empty paragraph when it was the last one", () => {
        const editor = testEditor(doc(paragraph("الف"), { type: "horizontalRule" }));
        expect(run(editor, deleteBlock(5))).toBe(true);
        expect(outline(editor)).toEqual(["الف"]);
        expect(run(editor, deleteBlock(0))).toBe(true);
        expect(postDocument(editor)).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    });
});

describe("turnInto", () => {
    it("offers every other text kind for text blocks and none for atoms or tables", () => {
        const editor = testEditor(doc(paragraph("الف"), { type: "horizontalRule" }));
        expect(turnIntoTargets(editor.state.doc.child(0))).not.toContain("paragraph");
        expect(turnIntoTargets(editor.state.doc.child(0))).toContain("h2");
        expect(turnIntoTargets(editor.state.doc.child(1))).toEqual([]);
    });

    it("turns a paragraph into a heading, a list and a callout, and a list back into a paragraph", () => {
        const editor = testEditor(doc(paragraph("متن")));
        expect(turnInto(editor, "h3", 0)).toBe(true);
        expect(postDocument(editor).content[0]).toMatchObject({ type: "heading", attrs: { level: 3 } });
        expect(turnInto(editor, "bulletList", 0)).toBe(true);
        expect(postDocument(editor).content[0]?.type).toBe("bulletList");
        expect(turnInto(editor, "paragraph", 0)).toBe(true);
        expect(postDocument(editor).content[0]).toEqual(paragraph("متن"));
        expect(turnInto(editor, "callout", 0)).toBe(true);
        expect(postDocument(editor).content[0]).toMatchObject({ type: "callout", attrs: { tone: "info" } });
        expect(turnInto(editor, "codeBlock", 0)).toBe(true);
        expect(postDocument(editor).content[0]).toMatchObject({ type: "codeBlock", content: [{ text: "متن" }] });
    });
});
