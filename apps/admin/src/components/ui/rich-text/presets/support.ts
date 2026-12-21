import { safeHref } from "@raayti/shared/light-markdown";
import Link from "@tiptap/extension-link";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { type AnyExtension, Extension } from "@tiptap/react";

import { lightDocFromJson, lightDocFromSource, lightDocToJson, type PmNode, serializeLightDoc } from "#/lib/support/light-doc";

import { buildCoreExtensions, type EditorKeyHandlers } from "../core/extensions";

/**
 * What the support editor leaves out of the core: everything light markdown cannot hold
 * (`@raayti/shared/light-markdown`, `docs/support.md` §5). Headings, italic and the like still
 * arrive by paste; the paste rules turn them into bold lines or plain words first.
 */
const OMITTED = [
    "heading",
    "italic",
    "strike",
    "underline",
    "horizontalRule",
    "table",
    "tableRow",
    "tableHeader",
    "tableCell",
    "image",
    "textAlign",
    "raaytiEditorKeys",
] as const;

/** The core's key map handlers; the support editor has no link popover, toolbar focus key or fullscreen. */
const NO_KEYS: { current: EditorKeyHandlers } = {
    current: { link: () => undefined, focusToolbar: () => undefined, escape: () => false },
};

/**
 * Light markdown has flat lists of one line-broken paragraph each, and quotes of plain lines: the
 * schema says the same, so the editor never builds a nested list or a list inside a quote that
 * the text could not store. Tab in a list item does nothing instead of nesting.
 */
function reshape(extension: AnyExtension): AnyExtension {
    if (extension.name === "listItem") return extension.extend({ content: "paragraph" });
    if (extension.name === "blockquote") return extension.extend({ content: "paragraph+" });
    return extension;
}

/** `http(s)` links only, the same rule as the stored text's autolinks (`safeHref`). */
const SupportLink = Link.configure({
    openOnClick: false,
    autolink: true,
    linkOnPaste: false,
    defaultProtocol: "https",
    isAllowedUri: (url) => safeHref(url) !== null,
    shouldAutoLink: (url) => /^https?:\/\//i.test(url),
    HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank", dir: "ltr" },
});

/**
 * Blocks that take their direction from their own first letter: paragraphs only. A list or quote
 * keeps the editor's direction (its markers and rule on the right in Persian); `dir="auto"` on it
 * would skip its paragraphs, which carry their own `dir`, find no letter and turn left to right.
 */
const AUTO_DIRECTION = new Set(["paragraph"]);

/**
 * Per-block direction: each paragraph with text takes its direction from its own first letter
 * (`dir="auto"`), so an English line in a Persian ticket reads left to right and the
 * reverse; code is always left to right. A decoration rather than an attribute: an empty block
 * must follow the editor's direction (with `dir="auto"` and no letter it would turn left to right,
 * and the placeholder with it).
 */
const BlockDirection = Extension.create({
    name: "raaytiSupportDirection",
    addGlobalAttributes() {
        return [
            {
                types: ["codeBlock"],
                attributes: { dir: { default: null, parseHTML: () => null, renderHTML: () => ({ dir: "ltr" }) } },
            },
        ];
    },
    addProseMirrorPlugins() {
        return [
            new Plugin({
                key: new PluginKey("raaytiSupportDirection"),
                props: {
                    decorations: (state) => {
                        const decorations: Decoration[] = [];
                        state.doc.descendants((node, pos) => {
                            if (!AUTO_DIRECTION.has(node.type.name)) return node.type.name !== "codeBlock";
                            if (node.textContent.trim() !== "") {
                                decorations.push(Decoration.node(pos, pos + node.nodeSize, { dir: "auto" }));
                            }
                            return true;
                        });
                        return DecorationSet.create(state.doc, decorations);
                    },
                },
            }),
        ];
    },
});

export interface SupportExtensionsOptions {
    placeholder: string;
    /** ⌘/Ctrl+Enter: send. Read through a ref, so the editor is built once. */
    submit: { current: () => void };
}

/**
 * The support ticket's schema: the core (`../core/extensions.ts`) with paragraphs, bold, inline
 * code, flat bullet and numbered lists, quotes, code blocks and `http(s)` links, and StarterKit's
 * Markdown input rules for them (`- `, `1. `, `> `, ```` ``` ````, `**x**`, `` `x` ``). ⌘/Ctrl+Enter
 * sends instead of breaking the line (it runs before StarterKit's hard break).
 */
export function buildSupportExtensions({ placeholder, submit }: SupportExtensionsOptions): AnyExtension[] {
    const send = Extension.create({
        name: "raaytiSupportSubmit",
        priority: 1000,
        addKeyboardShortcuts() {
            return {
                "Mod-Enter": () => {
                    submit.current();
                    return true;
                },
            };
        },
    });
    return [
        ...buildCoreExtensions({
            placeholder,
            dir: "rtl",
            keys: NO_KEYS,
            headings: [],
            parts: { codeBlock: {}, link: SupportLink, reshape, omit: OMITTED },
        }),
        BlockDirection,
        send,
    ];
}

/** The editor's content for a stored body. */
export function supportContent(source: string): { type: "doc"; content: PmNode[] } {
    return { type: "doc", content: lightDocToJson(lightDocFromSource(source)) };
}

/** What the ticket stores: the editor's document as light markdown (`""` when empty). */
export function supportBody(json: { content?: PmNode[] }): string {
    return serializeLightDoc(lightDocFromJson(json.content));
}
