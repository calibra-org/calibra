import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TextAlign, { type TextAlignOptions } from "@tiptap/extension-text-align";
import { type AnyExtension, Extension, ReactNodeViewRenderer } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

import { FigureImage } from "./image-node";
import { ImageView } from "./image-view";
import { HEADING_LEVELS, TEXT_ALIGNS } from "./model";

/** Callbacks the keymap reaches; read through a ref so the editor is built once. */
export interface EditorKeyHandlers {
    /** `Mod+K`: open the link popover. */
    link: () => void;
    /** `Alt+F10`: move focus to the toolbar. */
    focusToolbar: () => void;
    /** `Escape` in the text: leave fullscreen. `true` when it did something. */
    escape: () => boolean;
}

/**
 * Logical alignment (`start` / `center` / `end`) with shortcuts named after the side they move the
 * text to: `Mod+Shift+R` is right-aligned whatever the direction, so it means `start` in Persian
 * and `end` in English. `start` is stored as no alignment at all (the direction's default).
 */
const LogicalTextAlign = TextAlign.extend<TextAlignOptions & { rtl: boolean }>({
    addOptions() {
        return { ...this.parent!(), rtl: true };
    },
    addKeyboardShortcuts() {
        const right = this.options.rtl ? "start" : "end";
        const left = this.options.rtl ? "end" : "start";
        const set = (align: string) => () =>
            align === "start" ? this.editor.commands.unsetTextAlign() : this.editor.commands.setTextAlign(align);
        return { "Mod-Shift-r": set(right), "Mod-Shift-l": set(left), "Mod-Shift-e": set("center") };
    },
});

function editorKeys(handlers: { current: EditorKeyHandlers }) {
    return Extension.create({
        name: "raaytiEditorKeys",
        addKeyboardShortcuts() {
            return {
                "Mod-k": () => {
                    handlers.current.link();
                    return true;
                },
                "Alt-F10": () => {
                    handlers.current.focusToolbar();
                    return true;
                },
                "Mod-\\": () => this.editor.chain().unsetAllMarks().clearNodes().unsetTextAlign().run(),
                Escape: () => handlers.current.escape(),
            };
        },
    });
}

export interface BuildExtensionsOptions {
    placeholder: string;
    dir: "ltr" | "rtl";
    keys: { current: EditorKeyHandlers };
}

/**
 * The editor's schema: StarterKit (paragraph, H2–H4, bold / italic / underline / strike / inline
 * code, lists, quote, rule, hard break, undo) minus code blocks, our link, the figure image with
 * its React node view, tables (no column resizing: widths would be inline styles the storefront
 * drops) and logical text alignment on paragraphs and headings. Everything it can produce is in
 * the sanitizer's allowlist (`sanitize.ts`), and nothing outside it.
 */
export function buildExtensions({ placeholder, dir, keys }: BuildExtensionsOptions): AnyExtension[] {
    return [
        StarterKit.configure({
            heading: { levels: [...HEADING_LEVELS] },
            codeBlock: false,
            /** Registered below with our rel / target; StarterKit v3 would add a second copy. */
            link: false,
            dropcursor: { color: "hsl(var(--drag-indicator))", width: 2 },
        }),
        Link.configure({ openOnClick: false, HTMLAttributes: { rel: "noopener nofollow", target: "_blank" } }),
        Placeholder.configure({ placeholder }),
        FigureImage.extend({
            addNodeView() {
                return ReactNodeViewRenderer(ImageView);
            },
        }),
        Table.configure({ resizable: false, allowTableNodeSelection: false }),
        TableRow,
        TableHeader,
        TableCell,
        LogicalTextAlign.configure({
            types: ["heading", "paragraph"],
            alignments: [...TEXT_ALIGNS],
            defaultAlignment: null,
            rtl: dir === "rtl",
        }),
        editorKeys(keys),
    ];
}
