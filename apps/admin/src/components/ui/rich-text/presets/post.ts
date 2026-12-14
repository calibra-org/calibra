import { HEADING_LEVELS, POST_LIST_MAX_DEPTH, type PostDocument } from "@raayti/composer/post";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { type AnyExtension, type Editor, Extension } from "@tiptap/react";

import { buildCoreExtensions, type CoreExtensionsOptions } from "../core/extensions";
import { BlockHandle } from "../post/block-handle";
import { moveBlock } from "../post/block-move";
import { ButtonBlock } from "../post/button";
import { Callout } from "../post/callout";
import { postCodeBlock } from "../post/code-block";
import { Embed } from "../post/embed";
import { type EmbedPasteHandlers, embedPaste, NO_EMBED_PASTE_HANDLERS } from "../post/embed-paste";
import { FocusDim } from "../post/focus-dim";
import { Gallery } from "../post/gallery";
import { PostImage } from "../post/image";
import { PostInputRules } from "../post/input-rules";
import { PostLink } from "../post/link";
import { NO_PASTE_HANDLERS, type PasteHandlers, postPaste } from "../post/paste";
import { ProductCard } from "../post/product-card";
import { ProductGrid } from "../post/product-grid";
import { NO_SLASH_VIEW, type SlashHandlers, slashMenu } from "../post/slash-menu";
import { stripEditorOnly } from "../post/strip-editor-only";
import { TocMarker } from "../post/toc-marker";

/** Callbacks the post's own keys reach (read through a ref, like the core's). */
export interface PostKeyHandlers {
    /** `ArrowUp` at the very start of the text: back to the title field above the body. */
    focusTitle: () => void;
    /** `Mod+/`: the block menu for the caret's block (the gutter's handle menu). `true` when it opened. */
    blockMenu?: () => boolean;
}

export interface PostExtensionsOptions extends Omit<CoreExtensionsOptions, "headings" | "parts"> {
    postKeys: { current: PostKeyHandlers };
    /** The slash menu's view (`slash-menu-view.tsx`); without one the menu opens but takes no keys. */
    slash?: { current: SlashHandlers };
    /** Where a pasted remote image is imported and its outcome reported; without one, every import fails. */
    paste?: { current: PasteHandlers };
    /** Where a pasted video address that became a video block is reported (the «keep as a link» toast). */
    embedPaste?: { current: EmbedPasteHandlers };
}

/**
 * The post's content rules on top of the core's nodes (the composer's `POST_CHILDREN`). The `block`
 * group holds only what may sit anywhere (paragraphs and lists); headings, quotes, rules, code
 * blocks, tables and the post's own blocks are `topBlock`, which only the document holds. So a list
 * item, a callout or a table cell can never take a heading or an image, and a quote holds only
 * paragraphs: the editor cannot make a document the server refuses.
 */
function reshapePostNode(extension: AnyExtension): AnyExtension {
    switch (extension.name) {
        case "doc":
            return extension.extend({ content: "(block | topBlock)+" });
        case "heading":
        case "horizontalRule":
        case "table":
            return extension.extend({ group: "topBlock" });
        case "blockquote":
            return extension.extend({ group: "topBlock", content: "paragraph+" });
        case "codeBlock":
            return postCodeBlock(extension);
        default:
            return extension;
    }
}

/** Whether the selection is a caret at the very start of the document's first text. */
function atDocumentStart(editor: Editor): boolean {
    const { selection } = editor.state;
    return selection.empty && selection.$from.pos <= 1;
}

/** A quote's optional source (`cite`), kept through a load, a copy and paste, and a save; no editing UI yet. */
const QuoteCite = Extension.create({
    name: "raaytiQuoteCite",
    addGlobalAttributes() {
        return [
            {
                types: ["blockquote"],
                attributes: {
                    cite: {
                        default: null,
                        parseHTML: (element: HTMLElement) => element.getAttribute("data-cite"),
                        renderHTML: (attributes: Record<string, unknown>) =>
                            typeof attributes.cite === "string" ? { "data-cite": attributes.cite } : {},
                    },
                },
            },
        ];
    },
});

/** How deeply lists nest anywhere in `node` (a top-level list is depth 1). */
export function maxListDepth(node: PmNode): number {
    let deepest = 0;
    node.forEach((child) => {
        if (child.isTextblock || child.isAtom) return;
        const own = child.type.name === "bulletList" || child.type.name === "orderedList" ? 1 : 0;
        deepest = Math.max(deepest, own + maxListDepth(child));
    });
    return deepest;
}

/**
 * The two document limits the schema cannot express. A change that nests lists deeper than
 * {@link POST_LIST_MAX_DEPTH} (Tab, a drop) is refused unless the document already was that deep;
 * a paste is let through: the paste transform flattens pasted lists to the limit (`post/paste.ts`),
 * and a list pasted inside an already nested one is left for the server to report.
 * A second table of contents (pasted, dropped as a copy) is removed, keeping the first, because the
 * server refuses a post with two.
 */
const PostLimits = Extension.create({
    name: "raaytiPostLimits",
    addProseMirrorPlugins() {
        return [
            new Plugin({
                key: new PluginKey("raaytiPostLimits"),
                filterTransaction: (tr, state) => {
                    if (!tr.docChanged || tr.getMeta("uiEvent") === "paste") return true;
                    const depth = maxListDepth(tr.doc);
                    return depth <= POST_LIST_MAX_DEPTH || depth <= maxListDepth(state.doc);
                },
                appendTransaction: (transactions, _old, state) => {
                    if (!transactions.some((tr) => tr.docChanged)) return null;
                    const extra: number[] = [];
                    let seen = false;
                    state.doc.forEach((child, offset) => {
                        if (child.type.name !== "tocMarker") return;
                        if (seen) extra.push(offset);
                        seen = true;
                    });
                    if (extra.length === 0) return null;
                    const tr = state.tr;
                    for (const pos of extra.reverse()) tr.delete(pos, pos + 1);
                    return tr;
                },
            }),
        ];
    },
});

function postKeys(handlers: { current: PostKeyHandlers }) {
    return Extension.create({
        name: "raaytiPostKeys",
        addKeyboardShortcuts() {
            return {
                ArrowUp: () => {
                    if (!atDocumentStart(this.editor)) return false;
                    handlers.current.focusTitle();
                    return true;
                },
                "Alt-Shift-ArrowUp": () => moveBlock("up")(this.editor.state, this.editor.view.dispatch),
                "Alt-Shift-ArrowDown": () => moveBlock("down")(this.editor.state, this.editor.view.dispatch),
                "Mod-/": () => handlers.current.blockMenu?.() ?? false,
            };
        },
    });
}

/**
 * The blog post's schema: the shared core with H2–H4, its own image (`media_id`), link
 * (`LinkValue`) and code block (StarterKit's, with a language), plus the callout, the call-to-action
 * button, the table-of-contents marker, the video (embed), the gallery, the product card and the
 * product grid, under the post's content rules ({@link reshapePostNode}),
 * and the authoring aids: the slash menu, the block handle's hover tracking, block moves
 * (`Alt+Shift+↑/↓`), the block menu key (`Mod+/`), `:::` / `[toc]` shortcuts, focus dimming and
 * the paste transform (cleaned HTML, imported remote images, Persian letters and digits fixed; a
 * bare video address on an empty line becomes a video block).
 * The node and mark names, enums, defaults and caps are read from `@raayti/composer/post`, the
 * same definitions the API validates with. The document leaves the editor as JSON through
 * {@link postDocument}.
 */
export function buildPostExtensions({
    postKeys: keys,
    slash = NO_SLASH_VIEW,
    paste = NO_PASTE_HANDLERS,
    embedPaste: embedPasteHandlers = NO_EMBED_PASTE_HANDLERS,
    ...options
}: PostExtensionsOptions): AnyExtension[] {
    return [
        ...buildCoreExtensions({
            ...options,
            headings: HEADING_LEVELS,
            parts: { image: PostImage, link: PostLink, codeBlock: {}, reshape: reshapePostNode },
        }),
        Callout,
        ButtonBlock,
        TocMarker,
        Embed,
        Gallery,
        ProductCard,
        ProductGrid,
        QuoteCite,
        PostLimits,
        PostInputRules,
        embedPaste(embedPasteHandlers),
        postPaste(paste),
        slashMenu(slash),
        BlockHandle,
        FocusDim,
        postKeys(keys),
    ];
}

/** What the post stores: the editor's JSON without what only the editor needs. */
export function postDocument(editor: Pick<Editor, "getJSON">): PostDocument {
    return stripEditorOnly(editor.getJSON());
}
