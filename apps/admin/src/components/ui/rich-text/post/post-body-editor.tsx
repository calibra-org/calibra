"use client";

import { useEditor, useEditorState } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import { type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useMediaByIds } from "#/components/media-library/queries";
import { CONTENT_CLASS, EditorFrame, useEditorChrome } from "#/components/ui/rich-text/core/editor-frame";
import { pendingUploads } from "#/components/ui/rich-text/core/image-node";
import { cleanPastedHtml } from "#/components/ui/rich-text/core/paste";
import type { ToolbarBlock } from "#/components/ui/rich-text/core/toolbar";
import { buildPostExtensions, type PostKeyHandlers, postDocument } from "#/components/ui/rich-text/presets/post";
import { toast } from "#/components/ui/toast";
import { AlertTriangle, CodeXml, Info, ListTree, MousePointerClick } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import { insertButton } from "./button";
import { insertCallout } from "./callout";
import { POST_LINK_CODEC } from "./link";
import { postReadingMinutes, type PostDocument } from "./post-model";
import { hasTocMarker, insertTocMarker } from "./toc-marker";

/** What the editor screen reads from the body editor when it needs to (autosave, publish, preview). */
export interface PostBodyEditorHandle {
    /** The document as it stands, in the stored shape (`stripEditorOnly`). Serializes the whole tree: call it when saving, not per keystroke. */
    getDocument: () => PostDocument;
    /** Puts the caret in the body (`start`: when Enter leaves the title). */
    focus: (position?: "start" | "end") => void;
    /** Images still uploading (they are not in {@link getDocument} until they land). */
    pendingUploads: () => number;
}

export interface PostBodyEditorProps {
    /**
     * The document to show. Read on mount; afterwards only a NEW object replaces the content (a
     * conflict reload, a restored version), never the echo of what the editor itself produced.
     */
    value: PostDocument;
    /**
     * The body changed. Called per change without the document: the screen debounces and reads
     * {@link PostBodyEditorHandle.getDocument} when its autosave timer fires, so a keystroke never
     * serializes the whole post.
     */
    onDirty: () => void;
    /** `ArrowUp` at the very start of the body: focus the title field above it. */
    onFocusTitle?: () => void;
    dir?: "ltr" | "rtl";
    /** Shown in an empty body. */
    placeholder?: string;
    /** A trashed post: the text shows but nothing in it can change. */
    readOnly?: boolean;
    editorRef?: Ref<PostBodyEditorHandle>;
    /** Height of the empty body. */
    minHeightClass?: string;
}

/** The ids of images that show from the media library (stored with a `media_id`, no local `src`). */
function libraryImageIds(doc: {
    descendants: (visit: (node: { type: { name: string }; attrs: Record<string, unknown> }) => boolean) => void;
}): string {
    const ids = new Set<number>();
    doc.descendants((node) => {
        if (node.type.name === "image" && node.attrs.src === null && typeof node.attrs.media_id === "number") {
            ids.add(node.attrs.media_id);
        }
        return node.type.name !== "image";
    });
    return [...ids].sort((a, b) => a - b).join(",");
}

/**
 * The blog post's body editor: the post preset (`presets/post.ts`) in the shared editor frame. It
 * stores a structured `PostDocument` (JSON), never HTML: images are media-library ids (shown
 * through the library's by-ids query), links are `LinkValue`s from the shop link picker or a typed
 * address, and the toolbar's «بلوک» menu adds code blocks, callouts, a call-to-action button and
 * the table of contents. The footer adds the reading time to the word count.
 *
 * Loaded lazily through `LazyPostBodyEditor` (`components/ui/lazy-post-editor.tsx`); nothing in the
 * editor screen imports tiptap.
 */
export function PostBodyEditor({
    value,
    onDirty,
    onFocusTitle,
    dir = "rtl",
    placeholder,
    readOnly = false,
    editorRef,
    minHeightClass = "min-h-96",
}: PostBodyEditorProps) {
    const t = useTranslations("RichTextEditor");
    const locale = useLocale() as "fa" | "en";
    const chrome = useEditorChrome();
    const onDirtyRef = useRef(onDirty);
    const focusTitleRef = useRef(onFocusTitle);
    /** Built once: the post's key map calls through it to the current `onFocusTitle`. */
    const [postKeys] = useState<{ current: PostKeyHandlers }>(() => ({
        current: { focusTitle: () => focusTitleRef.current?.() },
    }));
    useLayoutEffect(() => {
        onDirtyRef.current = onDirty;
        focusTitleRef.current = onFocusTitle;
    });

    const editor = useEditor({
        extensions: buildPostExtensions({ placeholder: placeholder ?? t("postPlaceholder"), dir, keys: chrome.keys, postKeys }),
        content: value,
        editable: !readOnly,
        editorProps: {
            attributes: {
                class: cn(CONTENT_CLASS, minHeightClass),
                dir,
                role: "textbox",
                "aria-multiline": "true",
                "aria-label": t("postContentLabel"),
            },
            transformPastedHTML: cleanPastedHtml,
            ...chrome.editorProps,
        },
        onUpdate: () => onDirtyRef.current(),
        immediatelyRender: false,
    });

    /** A new `value` object is a replacement from outside (a reload); the first one is the initial content. */
    const shownValue = useRef(value);
    useEffect(() => {
        if (editor === null || value === shownValue.current) return;
        shownValue.current = value;
        editor.commands.setContent(value, { emitUpdate: false });
    }, [value, editor]);

    useEffect(() => {
        if (editor !== null && editor.isEditable === readOnly) editor.setEditable(!readOnly, false);
    }, [editor, readOnly]);

    useImperativeHandle(
        editorRef,
        () => ({
            getDocument: () => (editor === null ? shownValue.current : postDocument(editor)),
            focus: (position = "start") => editor?.commands.focus(position),
            pendingUploads: () => (editor === null ? 0 : pendingUploads(editor.state.doc)),
        }),
        [editor],
    );

    const idKey =
        useEditorState({
            editor,
            selector: ({ editor: instance }) => (instance === null ? "" : libraryImageIds(instance.state.doc)),
        }) ?? "";
    const ids = useMemo(() => (idKey === "" ? [] : idKey.split(",").map(Number)), [idKey]);
    const media = useMediaByIds(ids);
    const rows = media.data;
    const imageSrc = useCallback(
        (attrs: Record<string, unknown>) =>
            typeof attrs.media_id === "number" ? (rows?.get(attrs.media_id)?.url ?? null) : null,
        [rows],
    );

    const blocks = useMemo<ToolbarBlock[]>(
        () => [
            {
                id: "codeBlock",
                label: t("blocks.codeBlock.label"),
                Icon: CodeXml,
                keys: "Mod+Alt+C",
                run: (e) => e.chain().focus().toggleCodeBlock().run(),
            },
            { id: "callout", label: t("blocks.callout.label"), Icon: Info, run: (e) => insertCallout(e, "info") },
            {
                id: "calloutWarning",
                label: t("blocks.callout.warning"),
                Icon: AlertTriangle,
                run: (e) => insertCallout(e, "warning"),
            },
            { id: "button", label: t("blocks.button.label"), Icon: MousePointerClick, run: (e) => insertButton(e) },
            {
                id: "toc",
                label: t("blocks.toc.label"),
                Icon: ListTree,
                run: (e) => {
                    if (hasTocMarker(e.state.doc)) {
                        toast.add({ title: t("blocks.toc.exists"), timeout: 4000, data: { tone: "info" } });
                        return;
                    }
                    insertTocMarker(e);
                },
            },
        ],
        [t],
    );

    const contentLocale = dir === "ltr" ? "en" : "fa";
    const footer = useCallback(
        ({ words }: { words: number }) => (
            <span className="tabular-nums">
                {t("readingTime", { minutes: formatNumber(postReadingMinutes(words, contentLocale), locale) })}
            </span>
        ),
        [t, contentLocale, locale],
    );

    return (
        <EditorFrame
            chrome={chrome}
            editor={editor}
            dir={dir}
            minHeightClass={minHeightClass}
            linkCodec={POST_LINK_CODEC}
            blocks={blocks}
            imageSrc={imageSrc}
            footer={footer}
            readOnly={readOnly}
        />
    );
}
