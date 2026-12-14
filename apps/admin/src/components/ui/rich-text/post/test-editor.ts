import type { PostDocument } from "@raayti/composer/post";
import { Editor } from "@tiptap/react";

import type { EditorKeyHandlers } from "../core/extensions";
import { buildPostExtensions, type PostKeyHandlers } from "../presets/post";

import type { EmbedPasteHandlers } from "./embed-paste";
import type { PasteHandlers } from "./paste";
import type { SlashHandlers } from "./slash-menu";

/** Test-only: post editors built with the real preset, destroyed by {@link destroyTestEditors}. */
const created: Editor[] = [];

const KEYS: { current: EditorKeyHandlers } = {
    current: { link: () => undefined, focusToolbar: () => undefined, escape: () => false },
};

export interface TestEditorOptions {
    postKeys?: Partial<PostKeyHandlers>;
    slash?: { current: SlashHandlers };
    paste?: { current: PasteHandlers };
    embedPaste?: { current: EmbedPasteHandlers };
}

/**
 * jsdom lays nothing out, and ProseMirror measures a range to scroll the selection into view: give
 * ranges an empty box so `scrollIntoView` transactions run.
 */
function stubRangeGeometry(): void {
    const empty = () => new DOMRect(0, 0, 0, 0);
    if (typeof Range.prototype.getClientRects !== "function") {
        Range.prototype.getClientRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
    }
    if (typeof Range.prototype.getBoundingClientRect !== "function") Range.prototype.getBoundingClientRect = empty;
}

export function testEditor(content: PostDocument, options: TestEditorOptions = {}): Editor {
    /** Mounted in the document: tiptap only builds the view with an element (and focus needs one). */
    stubRangeGeometry();
    const element = document.body.appendChild(document.createElement("div"));
    const editor = new Editor({
        element,
        extensions: buildPostExtensions({
            placeholder: "متن",
            dir: "rtl",
            keys: KEYS,
            postKeys: { current: { focusTitle: () => undefined, ...options.postKeys } },
            slash: options.slash,
            paste: options.paste,
            embedPaste: options.embedPaste,
        }),
        content,
    });
    created.push(editor);
    return editor;
}

export function destroyTestEditors(): void {
    while (created.length > 0) {
        const editor = created.pop();
        const parent = editor?.view.dom.parentElement;
        editor?.destroy();
        parent?.remove();
    }
}

/**
 * Types `text` one character at a time the way the browser does: every `handleTextInput` prop (the
 * input rules, the slash menu) sees it first, and the character is inserted only when none takes it.
 */
export function typeText(editor: Editor, text: string): void {
    for (const char of text) {
        const { view } = editor;
        const { from, to } = view.state.selection;
        const handled = view.someProp("handleTextInput", (handle) => handle(view, from, to, char, () => view.state.tr));
        if (handled !== true) view.dispatch(view.state.tr.insertText(char, from, to));
    }
}

/** Presses `key` through the editor's key handlers; `true` when one of them took it. */
export function pressKey(editor: Editor, key: string, modifiers: KeyboardEventInit = {}): boolean {
    const { view } = editor;
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers });
    return view.someProp("handleKeyDown", (handle) => handle(view, event)) === true;
}

/** A paragraph node with `text` (none: empty). */
export function paragraph(text?: string) {
    return text === undefined ? { type: "paragraph" } : { type: "paragraph", content: [{ type: "text", text }] };
}
