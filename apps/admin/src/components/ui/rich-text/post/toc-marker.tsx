"use client";

import { POST_TEXT_CAPS } from "@raayti/composer/post";
import type { Node as PmNode } from "@tiptap/pm/model";
import {
    mergeAttributes,
    Node,
    NodeViewWrapper,
    type ReactNodeViewProps,
    ReactNodeViewRenderer,
    useEditorState,
} from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";

import { ListTree } from "#/icons";
import { cn } from "#/lib/utils";

/** One entry of the outline a TOC marker previews: a top-level H2 or H3. */
export interface TocEntry {
    level: 2 | 3;
    text: string;
}

/**
 * The H2 / H3 headings of the document, in order: what the storefront's table of contents lists
 * (the composer's `postHeadings`; headings are top-level only, so the top level is enough).
 */
export function tocEntries(doc: PmNode): TocEntry[] {
    const entries: TocEntry[] = [];
    doc.forEach((child) => {
        if (child.type.name !== "heading") return;
        const level = child.attrs.level as number;
        if (level !== 2 && level !== 3) return;
        const text = child.textContent.trim();
        if (text !== "") entries.push({ level, text });
    });
    return entries;
}

/**
 * Where the post's table of contents appears («فهرست مطالب»): an atom holding only an optional
 * title; the list itself is derived from the headings when the page renders. At most one per post,
 * so inserting a second one is refused (see {@link insertTocMarker}). A top-level block.
 */
export const TocMarker = Node.create({
    name: "tocMarker",
    group: "topBlock",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return { title: { default: "", parseHTML: (element: HTMLElement) => element.getAttribute("data-title") ?? "" } };
    },

    parseHTML() {
        return [{ tag: "div[data-toc-marker]" }];
    },

    renderHTML({ node, HTMLAttributes }) {
        const title = node.attrs.title as string;
        return ["div", mergeAttributes(HTMLAttributes, { "data-toc-marker": "", "data-title": title || null })];
    },

    addNodeView() {
        return ReactNodeViewRenderer(TocMarkerView);
    },
});

/** Whether the document already has its one table of contents. */
export function hasTocMarker(doc: PmNode): boolean {
    let found = false;
    doc.forEach((child) => {
        if (child.type.name === "tocMarker") found = true;
    });
    return found;
}

/** Inserts the table of contents at the selection; `false` when the post already has one. */
export function insertTocMarker(editor: Editor): boolean {
    if (hasTocMarker(editor.state.doc)) return false;
    return editor.chain().focus().insertContent({ type: "tocMarker" }).run();
}

function TocMarkerView({ node, updateAttributes, editor, selected }: ReactNodeViewProps) {
    const t = useTranslations("RichTextEditor.blocks.toc");
    const title = node.attrs.title as string;
    const entries = useEditorState({ editor, selector: ({ editor: instance }) => tocEntries(instance.state.doc) }) ?? [];
    return (
        <NodeViewWrapper
            data-drag-handle=""
            className={cn(
                "my-3 rounded-md border border-border border-dashed bg-inset px-3 py-2",
                selected && "outline-2 outline-selected-edge outline-offset-2",
            )}
        >
            <div contentEditable={false} className="flex items-center gap-2">
                <ListTree aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <input
                    type="text"
                    value={title}
                    readOnly={!editor.isEditable}
                    maxLength={POST_TEXT_CAPS.tocTitle}
                    placeholder={t("titlePlaceholder")}
                    aria-label={t("title")}
                    onChange={(event) => updateAttributes({ title: event.target.value })}
                    className="h-7 min-w-0 flex-1 rounded-md bg-transparent px-1 font-semibold text-body outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
            </div>
            <div contentEditable={false} className="ps-6 pt-1 text-meta text-muted-foreground">
                {entries.length === 0 ? (
                    <p>{t("empty")}</p>
                ) : (
                    <ol aria-label={t("preview")} className="flex flex-col gap-0.5">
                        {entries.map((entry, index) => (
                            <li key={`${index}-${entry.text}`} className={cn("truncate", entry.level === 3 && "ps-4")}>
                                {entry.text}
                            </li>
                        ))}
                    </ol>
                )}
            </div>
        </NodeViewWrapper>
    );
}
