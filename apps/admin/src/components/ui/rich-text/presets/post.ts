import { type AnyExtension, type Editor, Extension } from "@tiptap/react";

import { buildCoreExtensions, type CoreExtensionsOptions } from "../core/extensions";
import { ButtonBlock } from "../post/button";
import { Callout } from "../post/callout";
import { postCodeBlock } from "../post/code-block";
import { PostImage } from "../post/image";
import { PostLink } from "../post/link";
import { HEADING_LEVELS, type PostDocument } from "../post/post-model";
import { stripEditorOnly } from "../post/strip-editor-only";
import { TocMarker } from "../post/toc-marker";

/** Callbacks the post's own keys reach (read through a ref, like the core's). */
export interface PostKeyHandlers {
    /** `ArrowUp` at the very start of the text: back to the title field above the body. */
    focusTitle: () => void;
}

export interface PostExtensionsOptions extends Omit<CoreExtensionsOptions, "headings" | "parts"> {
    postKeys: { current: PostKeyHandlers };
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
            };
        },
    });
}

/**
 * The blog post's schema: the shared core with H2–H4, its own image (`media_id`), link
 * (`LinkValue`) and code block (StarterKit's, with a language), plus the callout, the call-to-action
 * button and the table-of-contents marker, under the post's content rules ({@link reshapePostNode}).
 * The node and mark names, enums and defaults are the composer's (`post/post-model.ts`, checked by
 * its parity test). The document leaves the editor as JSON through {@link postDocument}.
 */
export function buildPostExtensions({ postKeys: keys, ...options }: PostExtensionsOptions): AnyExtension[] {
    return [
        ...buildCoreExtensions({
            ...options,
            headings: HEADING_LEVELS,
            parts: { image: PostImage, link: PostLink, codeBlock: {}, reshape: reshapePostNode },
        }),
        Callout,
        ButtonBlock,
        TocMarker,
        QuoteCite,
        postKeys(keys),
    ];
}

/** What the post stores: the editor's JSON without what only the editor needs. */
export function postDocument(editor: Pick<Editor, "getJSON">): PostDocument {
    return stripEditorOnly(editor.getJSON());
}
