import type { Editor } from "@tiptap/react";

import type { HeadingLevel, ImageAlign, ImageSize, TextAlign } from "./model";

/** The block type the select shows: a paragraph or one of the heading levels. */
export type BlockType = "paragraph" | `h${HeadingLevel}`;

/**
 * Everything the toolbar and menus render from, re-derived on every editor transaction through
 * `useEditorState`. A flat object of primitives, so the selector's deep compare keeps it
 * referentially stable until something actually flips and memoized parts skip the re-render.
 */
export interface EditorUiState {
    ready: boolean;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    code: boolean;
    link: boolean;
    bulletList: boolean;
    orderedList: boolean;
    blockquote: boolean;
    block: BlockType;
    align: TextAlign;
    inTable: boolean;
    imageSelected: boolean;
    /** The selected image's size / place (so its bubble menu re-renders when they change). */
    imageSize: ImageSize | null;
    imageAlign: ImageAlign | null;
    canUndo: boolean;
    canRedo: boolean;
    /** Text marks and headings are meaningless in a code block / on a selected image. */
    canFormat: boolean;
}

export const EMPTY_UI_STATE: EditorUiState = {
    ready: false,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    code: false,
    link: false,
    bulletList: false,
    orderedList: false,
    blockquote: false,
    block: "paragraph",
    align: "start",
    inTable: false,
    imageSelected: false,
    imageSize: null,
    imageAlign: null,
    canUndo: false,
    canRedo: false,
    canFormat: false,
};

function blockOf(editor: Editor): BlockType {
    for (const level of [2, 3, 4] as const) {
        if (editor.isActive("heading", { level })) return `h${level}`;
    }
    return "paragraph";
}

function alignOf(editor: Editor): TextAlign {
    if (editor.isActive({ textAlign: "center" })) return "center";
    if (editor.isActive({ textAlign: "end" })) return "end";
    return "start";
}

export function readUiState(editor: Editor | null): EditorUiState {
    if (editor === null || editor.isDestroyed) return EMPTY_UI_STATE;
    const imageSelected = editor.isActive("image");
    return {
        ready: true,
        bold: editor.isActive("bold"),
        italic: editor.isActive("italic"),
        underline: editor.isActive("underline"),
        strike: editor.isActive("strike"),
        code: editor.isActive("code"),
        link: editor.isActive("link"),
        bulletList: editor.isActive("bulletList"),
        orderedList: editor.isActive("orderedList"),
        blockquote: editor.isActive("blockquote"),
        block: blockOf(editor),
        align: alignOf(editor),
        inTable: editor.isActive("table"),
        imageSelected,
        imageSize: imageSelected ? (editor.getAttributes("image").size as ImageSize) : null,
        imageAlign: imageSelected ? (editor.getAttributes("image").align as ImageAlign) : null,
        canUndo: editor.can().undo(),
        canRedo: editor.can().redo(),
        canFormat: !imageSelected,
    };
}

/**
 * Words and characters of the document's text. Words split on whitespace only: the zero-width
 * non-joiner inside a Persian word (می‌شود) is part of the word. Characters count everything but
 * line breaks between blocks, the way a merchant counts the text they typed.
 */
export function countText(text: string): { words: number; characters: number } {
    const trimmed = text.trim();
    if (trimmed === "") return { words: 0, characters: 0 };
    return {
        words: trimmed.split(/\s+/u).filter(Boolean).length,
        characters: Array.from(text.replace(/\n/g, "")).length,
    };
}
