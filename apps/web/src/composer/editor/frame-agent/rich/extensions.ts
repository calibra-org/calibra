import { coerceLink } from "@calibra/links";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { type AnyExtension, Extension, mergeAttributes, Node, textblockTypeInputRule, wrappingInputRule } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

import type { RichTextClasses } from "#/lib/content/rich-text";

/**
 * The in-place writer's schema: exactly the `RichDoc` model (headings 2 and 3 without marks,
 * paragraphs, quotes, bulleted and numbered lists, dividers; bold, italic and structured links)
 * and nothing else, so a paste can never bring in what the model cannot store. Every node renders
 * with the template's own classes (`data-cmp-rich-classes` on the page's rendering), so writing
 * looks exactly like the published page.
 */
export interface WriterHandlers {
    /** Undo / redo belong to the shell's history (the writer keeps none of its own). */
    onHistory: (action: "undo" | "redo") => boolean;
    /** Ctrl/⌘+K: ask for the link picker. */
    onLink: () => boolean;
    /** Esc: stop writing. */
    onEscape: () => boolean;
    /** Arrow and Enter keys while the block menu is open (true: the menu took the key). */
    onMenuKey: (key: "ArrowUp" | "ArrowDown" | "Enter" | "Tab") => boolean;
}

export interface WriterExtensionOptions {
    classes: RichTextClasses;
    placeholder: { empty: string; line: string };
    /** The writer's current handlers (a ref: the extension reads them when a key is pressed). */
    handlers: { readonly current: WriterHandlers };
}

/** Level 2 and 3 headings (`h1` pastes as 2, `h4`–`h6` as 3), plain text only, with `## ` / `### ` input rules. */
function headingNode(classes: RichTextClasses) {
    return Node.create({
        name: "heading",
        group: "block",
        content: "text*",
        marks: "",
        defining: true,
        addAttributes() {
            return { level: { default: 2, rendered: false } };
        },
        parseHTML() {
            return [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level: level <= 2 ? 2 : 3 } }));
        },
        renderHTML({ node, HTMLAttributes }) {
            const level = node.attrs.level === 3 ? 3 : 2;
            return [`h${level}`, mergeAttributes(HTMLAttributes, { class: level === 3 ? classes.h3 : classes.h2 }), 0];
        },
        addKeyboardShortcuts() {
            const toggle = (level: 2 | 3) => () =>
                this.editor.isActive("heading", { level })
                    ? this.editor.commands.setParagraph()
                    : this.editor.commands.setNode("heading", { level });
            return { "Mod-Alt-2": toggle(2), "Mod-Alt-3": toggle(3), "Mod-Alt-0": () => this.editor.commands.setParagraph() };
        },
        addInputRules() {
            return [
                textblockTypeInputRule({
                    find: /^(#{1,3})\s$/,
                    type: this.type,
                    getAttributes: (match) => ({ level: (match[1]?.length ?? 2) === 3 ? 3 : 2 }),
                }),
            ];
        },
    });
}

/**
 * A list item holds ONE paragraph (the model's item is one line of runs): a paste or an Enter can
 * never put a heading, a quote or a second list inside an item, so what the writer shows is what is
 * stored. Enter splits the item, Shift+Tab lifts it out of the list; there is no nesting.
 */
function listItemNode(classes: RichTextClasses) {
    return Node.create({
        name: "listItem",
        content: "paragraph",
        defining: true,
        parseHTML() {
            return [{ tag: "li" }];
        },
        renderHTML({ HTMLAttributes }) {
            return ["li", mergeAttributes(HTMLAttributes, { class: classes.li }), 0];
        },
        addKeyboardShortcuts() {
            return {
                Enter: () => this.editor.commands.splitListItem(this.name),
                "Shift-Tab": () => this.editor.commands.liftListItem(this.name),
            };
        },
    });
}

/** A quote holds paragraphs only (each one is a quote block of the model), with the `> ` input rule. */
function quoteNode(classes: RichTextClasses) {
    return Node.create({
        name: "blockquote",
        group: "block",
        content: "paragraph+",
        defining: true,
        parseHTML() {
            return [{ tag: "blockquote" }];
        },
        renderHTML({ HTMLAttributes }) {
            return ["blockquote", mergeAttributes(HTMLAttributes, { class: classes.quote }), 0];
        },
        addKeyboardShortcuts() {
            return { "Mod-Shift-b": () => this.editor.commands.toggleWrap(this.name) };
        },
        addInputRules() {
            return [wrappingInputRule({ find: /^\s*>\s$/, type: this.type })];
        },
    });
}

/**
 * Links carry the structured link (`@calibra/links`) next to their `href`: the picker's choice
 * survives as a shop link (it follows renames), and a pasted address becomes a URL link the
 * converter checks. `data-link` is read back only through `coerceLink`.
 */
function linkMark(classes: RichTextClasses) {
    return Link.extend({
        inclusive: false,
        addAttributes() {
            return {
                ...this.parent?.(),
                link: {
                    default: null,
                    parseHTML: (element: HTMLElement) => {
                        const raw = element.getAttribute("data-link");
                        if (!raw) return null;
                        try {
                            const coerced = coerceLink(JSON.parse(raw));
                            return coerced.ok ? coerced.link : null;
                        } catch {
                            return null;
                        }
                    },
                    renderHTML: (attributes: Record<string, unknown>) =>
                        attributes.link ? { "data-link": JSON.stringify(attributes.link) } : {},
                },
            };
        },
    }).configure({
        openOnClick: false,
        autolink: false,
        linkOnPaste: true,
        HTMLAttributes: { class: classes.link ?? null, rel: null, target: null },
        isAllowedUri: (url, context) => !url.trim().startsWith("//") && context.defaultValidate(url),
    });
}

/** Keys the writer handles itself (history, link, Esc, the block menu, no nested lists). */
function writerKeys(ref: { readonly current: WriterHandlers }) {
    const handlers = () => ref.current;
    return Extension.create({
        name: "writerKeys",
        priority: 1000,
        addKeyboardShortcuts() {
            const inList = () => this.editor.isActive("listItem");
            return {
                "Mod-z": () => handlers().onHistory("undo"),
                "Mod-Shift-z": () => handlers().onHistory("redo"),
                "Mod-y": () => handlers().onHistory("redo"),
                "Mod-k": () => handlers().onLink(),
                Escape: () => handlers().onEscape(),
                ArrowUp: () => handlers().onMenuKey("ArrowUp"),
                ArrowDown: () => handlers().onMenuKey("ArrowDown"),
                Enter: () => handlers().onMenuKey("Enter"),
                /** The model has one list level: Tab picks a menu choice, never nests a list item. */
                Tab: () => handlers().onMenuKey("Tab") || inList(),
                "Shift-Tab": () => inList(),
            };
        },
    });
}

export function writerExtensions({ classes, placeholder, handlers }: WriterExtensionOptions): AnyExtension[] {
    return [
        StarterKit.configure({
            heading: false,
            code: false,
            codeBlock: false,
            strike: false,
            underline: false,
            hardBreak: false,
            link: false,
            undoRedo: false,
            trailingNode: false,
            blockquote: false,
            listItem: false,
            paragraph: { HTMLAttributes: { class: classes.p ?? null } },
            bulletList: { HTMLAttributes: { class: classes.ul ?? null } },
            orderedList: { HTMLAttributes: { class: classes.ol ?? null } },
            horizontalRule: { HTMLAttributes: { class: classes.hr ?? null } },
            bold: { HTMLAttributes: { class: "font-bold" } },
        }),
        headingNode(classes),
        listItemNode(classes),
        quoteNode(classes),
        linkMark(classes),
        Placeholder.configure({
            showOnlyCurrent: true,
            includeChildren: false,
            placeholder: ({ editor, node }) => {
                if (editor.isEmpty) return placeholder.empty;
                return node.type.name === "paragraph" ? placeholder.line : "";
            },
        }),
        writerKeys(handlers),
    ];
}
