import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TextAlign, { type TextAlignOptions } from "@tiptap/extension-text-align";
import { type AnyExtension, Extension, getExtensionField, ReactNodeViewRenderer } from "@tiptap/react";
import StarterKit, { type StarterKitOptions } from "@tiptap/starter-kit";

import { FigureImage } from "./image-node";
import { ImageView } from "./image-view";
import { type HeadingLevel, TEXT_ALIGNS } from "./model";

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

export interface CoreExtensionsOptions {
    placeholder: string;
    dir: "ltr" | "rtl";
    keys: { current: EditorKeyHandlers };
    /** Heading levels the preset offers; the page's own `<h1>` stays outside the editor. */
    headings: readonly HeadingLevel[];
    /** What a preset swaps in for the core's own parts; anything left out is the description's. */
    parts?: CoreParts;
}

/** The parts of the core a preset may replace. */
export interface CoreParts {
    /** The block image node, with its node view (default: {@link FigureImage} + `ImageView`). */
    image?: AnyExtension;
    /** The link mark (default: `@tiptap/extension-link` with the description's `rel` / `target`). */
    link?: AnyExtension;
    /** Turns StarterKit's code block on with these options (off by default); `reshape` can extend it. */
    codeBlock?: StarterKitOptions["codeBlock"];
    /**
     * Reshapes each node StarterKit and the table extension register (its group or content
     * expression) before the editor sees it. The post preset uses it to keep headings, quotes,
     * rules, code blocks and tables out of lists, callouts and table cells.
     */
    reshape?: (extension: AnyExtension) => AnyExtension;
    /**
     * Extensions the preset leaves out, by name (`heading`, `italic`, `table`, `image`, `textAlign`,
     * `raaytiEditorKeys`, …): the support editor keeps only what its light-markdown text can hold.
     */
    omit?: readonly string[];
}

/**
 * The extensions StarterKit registers with `options`, one by one, so a preset can reshape a node
 * StarterKit owns: the kit only adds them (`addExtensions`), it has no behaviour of its own.
 */
function starterKitExtensions(options: Partial<StarterKitOptions>): AnyExtension[] {
    const kit = StarterKit.configure(options);
    const add = getExtensionField<() => AnyExtension[]>(kit, "addExtensions", {
        name: kit.name,
        options: kit.options,
        storage: kit.storage,
    });
    return add();
}

/**
 * The schema every preset shares: StarterKit (paragraph, the preset's headings, bold / italic /
 * underline / strike / inline code, lists, quote, rule, hard break, undo) minus code blocks, our
 * link, the figure image with its React node view, tables (no column resizing: widths would be
 * inline styles the storefront drops), logical text alignment on paragraphs and headings, and the
 * editor's key map. A preset swaps parts through `parts` (the post preset: its own image, link and
 * code block, and top-level-only blocks), adds its own nodes on top and decides how the document
 * leaves the editor (`presets/description.ts`: sanitized HTML; `presets/post.ts`: JSON).
 */
export function buildCoreExtensions({ placeholder, dir, keys, headings, parts = {} }: CoreExtensionsOptions): AnyExtension[] {
    const reshape = parts.reshape ?? ((extension: AnyExtension) => extension);
    const starter = starterKitExtensions({
        heading: { levels: [...headings] },
        codeBlock: parts.codeBlock ?? false,
        /** Registered below with our rel / target; StarterKit v3 would add a second copy. */
        link: false,
        dropcursor: { color: "hsl(var(--drag-indicator))", width: 2 },
    });
    const omit = new Set(parts.omit ?? []);
    const tables = [Table.configure({ resizable: false, allowTableNodeSelection: false }), TableRow, TableHeader, TableCell];
    const extensions = [
        ...starter.map(reshape),
        parts.link ?? Link.configure({ openOnClick: false, HTMLAttributes: { rel: "noopener nofollow", target: "_blank" } }),
        Placeholder.configure({ placeholder }),
        parts.image ??
            FigureImage.extend({
                addNodeView() {
                    return ReactNodeViewRenderer(ImageView);
                },
            }),
        ...tables.map(reshape),
        LogicalTextAlign.configure({
            types: ["heading", "paragraph"],
            alignments: [...TEXT_ALIGNS],
            defaultAlignment: null,
            rtl: dir === "rtl",
        }),
        editorKeys(keys),
    ];
    return omit.size === 0 ? extensions : extensions.filter((extension) => !omit.has(extension.name));
}
