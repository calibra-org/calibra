import { countWords } from "@raayti/composer/post";
import { NodeSelection } from "@tiptap/pm/state";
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
    /** The cursor is in a code block (presets that have one: the post). */
    codeBlock: boolean;
    block: BlockType;
    align: TextAlign;
    inTable: boolean;
    imageSelected: boolean;
    /** The selected image's size / place (so its bubble menu re-renders when they change). */
    imageSize: ImageSize | null;
    imageAlign: ImageAlign | null;
    canUndo: boolean;
    canRedo: boolean;
    /** Text marks and headings are meaningless in a code block / on a selected image or other block atom. */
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
    codeBlock: false,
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

/**
 * A block atom (an image; in a post also the button or the TOC marker) is selected
 * as a whole. A horizontal rule is left out: formatting stays available around it as before.
 */
function blockAtomSelected(editor: Editor): boolean {
    const { selection } = editor.state;
    if (!(selection instanceof NodeSelection)) return false;
    const { node } = selection;
    return node.isBlock && node.isAtom && node.type.name !== "horizontalRule";
}

export function readUiState(editor: Editor | null): EditorUiState {
    if (editor === null || editor.isDestroyed) return EMPTY_UI_STATE;
    const imageSelected = editor.isActive("image");
    /** `isActive` throws for a node type the schema lacks (the description has no code block). */
    const codeBlock = editor.schema.nodes.codeBlock !== undefined && editor.isActive("codeBlock");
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
        codeBlock,
        block: blockOf(editor),
        align: alignOf(editor),
        inTable: editor.isActive("table"),
        imageSelected,
        imageSize: imageSelected ? (editor.getAttributes("image").size as ImageSize) : null,
        imageAlign: imageSelected ? (editor.getAttributes("image").align as ImageAlign) : null,
        canUndo: editor.can().undo(),
        canRedo: editor.can().redo(),
        canFormat: !imageSelected && !codeBlock && !blockAtomSelected(editor),
    };
}

/**
 * Words and characters of the document's text. Words are `@raayti/composer/post`'s `countWords`
 * (the rule the API stores a post's word count with): they split on whitespace only, so the
 * zero-width non-joiner inside a Persian word (می‌شود) is part of the word. Characters count everything but
 * line breaks between blocks, the way a merchant counts the text they typed.
 */
export function countText(text: string): { words: number; characters: number } {
    const trimmed = text.trim();
    if (trimmed === "") return { words: 0, characters: 0 };
    return {
        words: countWords(trimmed),
        characters: Array.from(text.replace(/\n/g, "")).length,
    };
}
