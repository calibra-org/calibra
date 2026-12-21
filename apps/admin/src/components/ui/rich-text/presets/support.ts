import { LIGHT_LIST_MAX_DEPTH, type LightDir, safeHref, textDirection } from "@raayti/shared/light-markdown";
import Link from "@tiptap/extension-link";
import type { Node as PmNodeType } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { type AnyExtension, type Editor, Extension, ReactNodeViewRenderer, wrappingInputRule } from "@tiptap/react";

import {
    lightDocFromJson,
    lightDocFromSource,
    lightDocToJson,
    type PmNode,
    readDir,
    serializeLightDoc,
} from "#/lib/support/light-doc";

import { buildCoreExtensions, type EditorKeyHandlers } from "../core/extensions";
import { type SlashHandlers, slashMenu } from "../core/slash";
import { SupportCodeBlockView } from "../support/support-code-block";

/**
 * What the support editor leaves out of the core: everything light markdown cannot hold
 * (`@raayti/shared/light-markdown`, `docs/support.md` §5). Headings, italic and the like still
 * arrive by paste; the paste rules turn them into bold lines or plain words first. The core's key
 * map goes too: the support editor binds its own `Mod+K` (its link popover) below.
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

/** Nothing reaches the core's own key handlers (`raaytiEditorKeys` is omitted). */
const NO_KEYS: { current: EditorKeyHandlers } = {
    current: { link: () => undefined, focusToolbar: () => undefined, escape: () => false },
};

/** Two spaces: what Tab adds at the start of a code line, and the most Shift+Tab takes away. */
const CODE_INDENT = "  ";

/**
 * Light markdown nests lists `LIGHT_LIST_MAX_DEPTH` deep, each item one line-broken paragraph with
 * at most one list under it, and quotes hold plain lines: the schema says the same, so the editor
 * never builds a document the text could not store. The code block gets the support node view
 * (language picker, left to right).
 */
function reshape(extension: AnyExtension): AnyExtension {
    if (extension.name === "listItem") return extension.extend({ content: "paragraph (bulletList | orderedList)?" });
    if (extension.name === "blockquote") return extension.extend({ content: "paragraph+" });
    if (extension.name === "codeBlock") {
        return extension.extend({
            addNodeView() {
                return ReactNodeViewRenderer(SupportCodeBlockView);
            },
        });
    }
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
 * A textblock's direction from its first strong letter, skipping inline code and links (drawn left
 * to right in their own isolate, as the thread draws them), or `null` when it has none.
 */
export function textblockDirection(node: PmNodeType): LightDir | null {
    let found: LightDir | null = null;
    node.descendants((child) => {
        if (found !== null) return false;
        if (!child.isText) return true;
        if (child.marks.some((mark) => mark.type.name === "code" || mark.type.name === "link")) return false;
        found = textDirection(child.text ?? "");
        return false;
    });
    return found;
}

/** A paragraph's direction: the writer's choice (`dir` attribute), else its first letter. */
function paragraphDirection(node: PmNodeType): LightDir | null {
    return readDir(node.attrs.dir) ?? textblockDirection(node);
}

/** A list item's, quote's or list's direction: its first paragraph's. */
function containerDirection(node: PmNodeType): LightDir | null {
    let first: PmNodeType | null = null;
    node.descendants((child) => {
        if (first !== null) return false;
        if (child.type.name === "paragraph") {
            first = child;
            return false;
        }
        return true;
    });
    return first === null ? null : paragraphDirection(first);
}

const CONTAINERS = new Set(["listItem", "blockquote", "bulletList", "orderedList"]);

/**
 * Every block's direction, set the way the thread sets it (`light-body.tsx`): a paragraph from the
 * writer's choice or its first letter, a list item, quote and list from their first paragraph, code
 * always left to right. Explicit `dir` values rather than `dir="auto"` (which skips descendants that
 * carry their own `dir`, so a list or quote would never find a letter); a block with no letter and
 * no choice keeps the editor's direction, the placeholder with it. A paragraph stores the writer's
 * choice as its `dir` attribute (the stored text's LRM / RLM mark).
 */
const BlockDirection = Extension.create({
    name: "raaytiSupportDirection",
    addGlobalAttributes() {
        return [
            {
                types: ["paragraph"],
                attributes: {
                    dir: {
                        default: null,
                        parseHTML: (element: HTMLElement) => readDir(element.getAttribute("data-dir")) ?? null,
                        renderHTML: (attributes: Record<string, unknown>) => {
                            const dir = readDir(attributes.dir);
                            return dir ? { "data-dir": dir } : {};
                        },
                    },
                },
            },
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
                            const name = node.type.name;
                            if (name === "codeBlock") return false;
                            const dir =
                                name === "paragraph"
                                    ? paragraphDirection(node)
                                    : CONTAINERS.has(name)
                                      ? containerDirection(node)
                                      : null;
                            if (dir !== null) decorations.push(Decoration.node(pos, pos + node.nodeSize, { dir }));
                            return name !== "paragraph";
                        });
                        return DecorationSet.create(state.doc, decorations);
                    },
                },
            }),
        ];
    },
});

/** How many list items hold the selection's start. */
function listDepth(editor: Editor): number {
    const { $from } = editor.state.selection;
    let depth = 0;
    for (let level = $from.depth; level > 0; level -= 1) if ($from.node(level).type.name === "listItem") depth += 1;
    return depth;
}

/** Shift+Tab in code: removes up to two spaces from the start of each selected line. */
function outdentCode(editor: Editor): boolean {
    const { state } = editor;
    const { $from, from, to } = state.selection;
    const base = $from.start();
    const text = $from.parent.textContent;
    const relFrom = from - base;
    const relTo = Math.min(to - base, text.length);
    const starts: number[] = [];
    let at = relFrom === 0 ? 0 : text.lastIndexOf("\n", relFrom - 1) + 1;
    starts.push(at);
    let next = text.indexOf("\n", at);
    while (next !== -1 && next < relTo) {
        at = next + 1;
        starts.push(at);
        next = text.indexOf("\n", at);
    }
    let tr = state.tr;
    for (const start of starts.reverse()) {
        const spaces = /^ {1,2}/.exec(text.slice(start))?.[0].length ?? 0;
        if (spaces > 0) tr = tr.delete(base + start, base + start + spaces);
    }
    if (tr.docChanged) editor.view.dispatch(tr);
    return true;
}

/**
 * Tab and Shift+Tab where they mean something: in code they indent and outdent the line, in a list
 * they nest the item (up to `LIGHT_LIST_MAX_DEPTH` levels) or lift it out. Anywhere else they move
 * focus like in any other field.
 */
const SupportTabs = Extension.create({
    name: "raaytiSupportTabs",
    priority: 200,
    addKeyboardShortcuts() {
        return {
            Tab: ({ editor }) => {
                if (editor.isActive("codeBlock")) return editor.commands.insertContent(CODE_INDENT);
                if (!editor.isActive("listItem")) return false;
                if (listDepth(editor) < LIGHT_LIST_MAX_DEPTH) editor.commands.sinkListItem("listItem");
                return true;
            },
            "Shift-Tab": ({ editor }) => {
                if (editor.isActive("codeBlock")) return outdentCode(editor);
                if (!editor.isActive("listItem")) return false;
                editor.commands.liftListItem("listItem");
                return true;
            },
        };
    },
});

/** Persian / Arabic-Indic digits → ASCII. */
function asciiDigits(value: string): string {
    return value
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/**
 * Markdown shortcuts a Persian keyboard types: `۱. ` / `۱) ` and `1) ` start a numbered list (at
 * that number), `• ` a bullet list. StarterKit's own (`- `, `* `, `1. `, `> `, ```` ``` ````) stay.
 */
const PersianShortcuts = Extension.create({
    name: "raaytiSupportShortcuts",
    addInputRules() {
        const { orderedList, bulletList } = this.editor.schema.nodes;
        if (!orderedList || !bulletList) return [];
        return [
            wrappingInputRule({
                find: /^([0-9۰-۹٠-٩]{1,3})[.)]\s$/,
                type: orderedList,
                getAttributes: (match) => ({ start: Number(asciiDigits(match[1] ?? "1")) || 1 }),
                joinPredicate: (match, node) => node.childCount + node.attrs.start === Number(asciiDigits(match[1] ?? "1")),
            }),
            wrappingInputRule({ find: /^\s*•\s$/, type: bulletList }),
        ];
    },
});

/** Sets the writer's direction (`null`: from the text) on every paragraph the selection touches. */
export function setBlockDirection(editor: Editor, dir: LightDir | null): void {
    const { state } = editor;
    const { from, to } = state.selection;
    let tr = state.tr;
    state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name !== "paragraph") return true;
        if ((readDir(node.attrs.dir) ?? null) !== dir) tr = tr.setNodeAttribute(pos, "dir", dir);
        return false;
    });
    if (tr.docChanged)
        editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(from), tr.mapping.map(to))));
    editor.commands.focus();
}

/** The writer's direction on the paragraph at the caret (`null`: from its text). */
export function blockDirectionAt(editor: Editor): LightDir | null {
    const { $from } = editor.state.selection;
    for (let level = $from.depth; level > 0; level -= 1) {
        const node = $from.node(level);
        if (node.type.name === "paragraph") return readDir(node.attrs.dir) ?? null;
    }
    return null;
}

export interface SupportExtensionsOptions {
    placeholder: string;
    /** ⌘/Ctrl+Enter: send. Read through a ref, so the editor is built once. */
    submit: { current: () => void };
    /** ⌘/Ctrl+K: the link popover. */
    link: { current: () => void };
    /** The slash menu's view (`support-slash-menu.tsx`). */
    slash: { current: SlashHandlers };
}

/**
 * The support ticket's schema: the core (`../core/extensions.ts`) with paragraphs, bold, inline
 * code, bullet and numbered lists nested three deep, quotes, code blocks with a language and
 * `http(s)` links, plus each block's direction, StarterKit's Markdown input rules and the Persian
 * keyboard's, Tab / Shift+Tab in lists and code, undo / redo, the `/` menu, ⌘/Ctrl+K for a link and
 * ⌘/Ctrl+Enter to send (it runs before StarterKit's hard break).
 */
export function buildSupportExtensions({ placeholder, submit, link, slash }: SupportExtensionsOptions): AnyExtension[] {
    const keys = Extension.create({
        name: "raaytiSupportKeys",
        priority: 1000,
        addKeyboardShortcuts() {
            return {
                "Mod-Enter": () => {
                    submit.current();
                    return true;
                },
                "Mod-k": () => {
                    link.current();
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
        SupportTabs,
        PersianShortcuts,
        slashMenu(slash),
        keys,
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
