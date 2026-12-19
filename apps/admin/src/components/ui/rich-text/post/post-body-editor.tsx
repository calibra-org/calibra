"use client";

import { embedPageUrl, type EmbedTarget, POST_TEXT_CAPS, postReadingMinutes, type PostDocument } from "@raayti/composer/post";
import { OverlayTarget } from "@raayti/panel-kit/motion";
import { type Editor, useEditor, useEditorState } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import { type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useImportMedia, useMediaMapByIds } from "#/components/media-library/queries";
import { MediaPicker } from "#/components/media-picker";
import { CONTENT_CLASS, EditorFrame, type EditorOverlayApi, useEditorChrome } from "#/components/ui/rich-text/core/editor-frame";
import { pendingUploads } from "#/components/ui/rich-text/core/image-node";
import type { ToolbarBlock } from "#/components/ui/rich-text/core/toolbar";
import { buildPostExtensions, type PostKeyHandlers, postDocument } from "#/components/ui/rich-text/presets/post";
import { toast } from "#/components/ui/toast";
import {
    AlertTriangle,
    CodeXml,
    Images,
    Info,
    LayoutGrid,
    ListTree,
    MousePointerClick,
    ShoppingBag,
    SquarePlay,
    Wand2,
} from "#/icons";
import { formatNumber } from "#/lib/format";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { BlockGutter, type GutterHandlers } from "./block-gutter";
import { type PostBlocksUi, PostBlocksUiContext } from "./blocks-ui";
import { insertButton } from "./button";
import { insertCallout } from "./callout";
import { embedToLink, insertEmbed, replaceEmbed } from "./embed";
import { EmbedDialog } from "./embed-dialog";
import { NO_EMBED_PASTE_HANDLERS, type EmbedPasteHandlers } from "./embed-paste";
import { isFocusDimmed, setFocusDim } from "./focus-dim";
import { addGalleryImages, insertGallery } from "./gallery";
import { readGalleryItems } from "./gallery-model";
import { POST_LINK_CODEC } from "./link";
import { NO_PASTE_HANDLERS, type PasteHandlers } from "./paste";
import { insertProductCard } from "./product-card";
import { insertProductGrid } from "./product-grid";
import { NO_SLASH_VIEW, type SlashHandlers } from "./slash-menu";
import { SlashMenuView } from "./slash-menu-view";
import { hasTocMarker, insertTocMarker } from "./toc-marker";
import { fixPostTypography } from "./typography-fix";

/** What the editor screen reads from the body editor when it needs to (autosave, publish, preview). */
export interface PostBodyEditorHandle {
    /** The document as it stands, in the stored shape (`stripEditorOnly`). Serializes the whole tree: call it when saving, not per keystroke. */
    getDocument: () => PostDocument;
    /** Puts the caret in the body (`start`: when Enter leaves the title). */
    focus: (position?: "start" | "end") => void;
    /** Images still uploading or importing (they are not in {@link getDocument} until they land). */
    pendingUploads: () => number;
    /** Runs the Persian typography fixer over the post, with the undo toast; returns how many fixes it made. */
    fixTypography: () => number;
    /** Puts the caret at the start of the top-level block at `index` and scrolls it into view (the outline). */
    scrollToBlock: (index: number) => void;
    /** Turns focus mode's dimming on or off (`Mod+Shift+F` in the text does the same). */
    setFocusMode: (on: boolean) => void;
    /**
     * A click in the empty canvas under the text: the caret goes to the end to keep writing, in the
     * last line when it is an empty paragraph, else in a new paragraph after the last block.
     */
    continueAtEnd: () => void;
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
    /** Focus mode's dimming turned on or off (by `Mod+Shift+F` or {@link PostBodyEditorHandle.setFocusMode}). */
    onFocusModeChange?: (on: boolean) => void;
    /** How many images are still uploading or importing changed (the screen holds publish, preview and leave on it). */
    onUploadsChange?: (count: number) => void;
    /** Where the slim formatting bar renders (the screen's sticky bar above the title); without it the bar sticks above the text. */
    toolbarHost?: HTMLElement | null;
    /** Where the word count and reading time render (the screen header's meta line). */
    footerHost?: HTMLElement | null;
}

/** The server's caps on an image's alt text and caption (a library alt text may run to 512). */
const IMAGE_TEXT_CAPS = { alt: POST_TEXT_CAPS.alt, caption: POST_TEXT_CAPS.caption } as const;

/** The post body's text box: room at its logical start for the block gutter (`globals.css`). */
const POST_BODY_CLASS = "post-body";

/** The ids of pictures that show from the media library: images stored with a `media_id` (no local `src`) and gallery items. */
function libraryImageIds(doc: {
    descendants: (visit: (node: { type: { name: string }; attrs: Record<string, unknown> }) => boolean) => void;
}): string {
    const ids = new Set<number>();
    doc.descendants((node) => {
        if (node.type.name === "image" && node.attrs.src === null && typeof node.attrs.media_id === "number") {
            ids.add(node.attrs.media_id);
        }
        if (node.type.name === "gallery") for (const item of readGalleryItems(node.attrs.items)) ids.add(item.media_id);
        return node.type.name !== "image" && node.type.name !== "gallery";
    });
    return [...ids].sort((a, b) => a - b).join(",");
}

/** The video dialog's job: a new block at the selection, or another video in the embed at `pos`. */
type EmbedJob = { key: number; mode: "insert" } | { key: number; mode: "replace"; pos: number; url: string };

/** The gallery picker's job: a new gallery at the selection, or more pictures for the one at `pos`. */
type GalleryJob = { key: number; mode: "insert" } | { key: number; mode: "add"; pos: number };

let jobSequence = 0;
function nextJob(): number {
    jobSequence += 1;
    return jobSequence;
}

/** The media rows a gallery takes from the picker (alt and caption seed its items). */
function galleryPicks(selection: AdminMedia | AdminMedia[]) {
    return (Array.isArray(selection) ? selection : [selection]).map((media) => ({
        id: media.id,
        alt: media.alt,
        caption: media.caption,
    }));
}

/**
 * The blog post's body editor: the post preset (`presets/post.ts`) in the shared editor frame. It
 * stores a structured `PostDocument` (JSON), never HTML: images are media-library ids (shown
 * through the library's by-ids query), links are `LinkValue`s from the shop link picker or a typed
 * address. Videos (Aparat, YouTube), galleries, product cards and product grids are atoms edited in
 * their node views; the video dialog and the gallery's media picker live here, once per editor. Blocks come from the slash menu (`/`), the gutter's «+» beside each block (whose «⋮⋮»
 * handle drags the block or opens its menu) and the toolbar's «بلوک» menu; `:::` and `[toc]` are
 * shortcuts, `Alt+Shift+↑/↓` moves a block and `Mod+Shift+F` dims all but the block being
 * written. A paste from Google Docs, Word or a web page is cleaned, its remote images imported into
 * the media library and its Arabic letters and digits fixed (`paste.ts`); «اصلاح نگارش فارسی» in the
 * toolbar's «بیشتر» runs the whole typography fixer. It is the frame's `document` variant: no box, the
 * text sits on the page; the slim toolbar and the counts (with the reading time) render where the
 * screen puts them.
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
    onFocusModeChange,
    onUploadsChange,
    toolbarHost,
    footerHost,
}: PostBodyEditorProps) {
    const t = useTranslations("RichTextEditor");
    const locale = useLocale() as "fa" | "en";
    const chrome = useEditorChrome();
    const onDirtyRef = useRef(onDirty);
    const focusTitleRef = useRef(onFocusTitle);
    /** Set by the gutter and the slash menu's view once they render; the key maps call through them. */
    const [gutterKeys] = useState<{ current: GutterHandlers }>(() => ({ current: { openMenu: () => false } }));
    const [slashKeys] = useState<{ current: SlashHandlers }>(() => ({ current: NO_SLASH_VIEW.current }));
    /** Pasted remote images import through the media library; the outcome is one toast per paste. */
    const importMedia = useImportMedia();
    const pasteHostRef = useRef<PasteHandlers>(NO_PASTE_HANDLERS.current);
    /** Built once: the paste calls through it to the current import mutation and translations. */
    const [pasteHandlers] = useState<{ current: PasteHandlers }>(() => ({
        current: {
            importImage: (url, alt) => pasteHostRef.current.importImage(url, alt),
            onImportsSettled: (result) => pasteHostRef.current.onImportsSettled(result),
        },
    }));
    /** A pasted video address became a video block: offer to keep it as a link instead. */
    const embedPasteHostRef = useRef<EmbedPasteHandlers>(NO_EMBED_PASTE_HANDLERS.current);
    const [embedPasteHandlers] = useState<{ current: EmbedPasteHandlers }>(() => ({
        current: { onEmbedPasted: (pos, url, target) => embedPasteHostRef.current.onEmbedPasted(pos, url, target) },
    }));
    const [embedJob, setEmbedJob] = useState<EmbedJob | null>(null);
    const [galleryJob, setGalleryJob] = useState<GalleryJob | null>(null);
    /** Built once: the post's key map calls through it to the current `onFocusTitle` and the gutter. */
    const [postKeys] = useState<{ current: PostKeyHandlers }>(() => ({
        current: { focusTitle: () => focusTitleRef.current?.(), blockMenu: () => gutterKeys.current.openMenu() },
    }));
    useLayoutEffect(() => {
        onDirtyRef.current = onDirty;
        focusTitleRef.current = onFocusTitle;
        pasteHostRef.current = {
            importImage: async (url, alt) => {
                const media = await importMedia.mutateAsync({ url, alt });
                return { url: media.url, width: media.width, height: media.height, id: media.id };
            },
            onImportsSettled: ({ imported, failed }) => {
                if (failed > 0) {
                    toast.add({
                        title: t("paste.imageImportFailed", { count: failed }),
                        timeout: 6000,
                        data: { tone: "warning" },
                    });
                } else if (imported > 0) {
                    toast.add({ title: t("paste.imported", { count: imported }), timeout: 3000, data: { tone: "success" } });
                }
            },
        };
    });

    /**
     * The same extension instances and props on every render: `useEditor` compares them by identity
     * and would otherwise reset the editor's options (`setProps` + `updateState`) per render.
     */
    const bodyPlaceholder = placeholder ?? t("postPlaceholder");
    const extensions = useMemo(
        () =>
            buildPostExtensions({
                placeholder: bodyPlaceholder,
                dir,
                keys: chrome.keys,
                postKeys,
                slash: slashKeys,
                paste: pasteHandlers,
                embedPaste: embedPasteHandlers,
            }),
        [bodyPlaceholder, dir, chrome.keys, postKeys, slashKeys, pasteHandlers, embedPasteHandlers],
    );
    const contentLabel = t("postContentLabel");
    const editorProps = useMemo(
        () => ({
            attributes: {
                class: cn(CONTENT_CLASS, POST_BODY_CLASS, minHeightClass),
                dir,
                role: "textbox",
                "aria-multiline": "true",
                "aria-label": contentLabel,
            },
            ...chrome.editorProps,
        }),
        [minHeightClass, dir, contentLabel, chrome.editorProps],
    );
    const editor = useEditor({
        extensions,
        content: value,
        editable: !readOnly,
        editorProps,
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

    useLayoutEffect(() => {
        embedPasteHostRef.current = {
            onEmbedPasted: (pos, url) => {
                if (editor === null) return;
                const made = editor.state.doc;
                toast.add({
                    title: t("blocks.embed.pasted"),
                    timeout: 6000,
                    data: {
                        tone: "success",
                        action: {
                            label: t("blocks.embed.keepLink"),
                            onAction: () => {
                                if (!editor.isDestroyed && editor.state.doc === made) embedToLink(editor, pos, url);
                            },
                        },
                    },
                });
            },
        };
    });

    /** The typography fixer with its toast: how many fixes, and «بازگرداندن» while nothing else changed. */
    const fixTypography = useCallback((): number => {
        if (editor === null || !editor.isEditable) return 0;
        const count = fixPostTypography(editor);
        if (count === 0) {
            toast.add({ title: t("typography.none"), timeout: 3000, data: { tone: "info" } });
            return 0;
        }
        const fixed = editor.state.doc;
        toast.add({
            title: t("typography.fixed", { count }),
            timeout: 6000,
            data: {
                tone: "success",
                action: {
                    label: t("typography.undo"),
                    onAction: () => {
                        if (!editor.isDestroyed && editor.state.doc === fixed) editor.commands.undo();
                    },
                },
            },
        });
        return count;
    }, [editor, t]);

    useImperativeHandle(
        editorRef,
        () => ({
            getDocument: () => (editor === null ? shownValue.current : postDocument(editor)),
            focus: (position = "start") => editor?.commands.focus(position),
            pendingUploads: () => (editor === null ? 0 : pendingUploads(editor.state.doc)),
            fixTypography,
            scrollToBlock: (index) => {
                if (editor === null || editor.isDestroyed) return;
                const { doc } = editor.state;
                if (index < 0 || index >= doc.childCount) return;
                let pos = 0;
                for (let child = 0; child < index; child += 1) pos += doc.child(child).nodeSize;
                const block = doc.child(index);
                editor
                    .chain()
                    .focus()
                    .setTextSelection(block.isTextblock ? pos + 1 : pos)
                    .run();
                const dom = editor.view.nodeDOM(pos);
                if (dom instanceof HTMLElement) dom.scrollIntoView({ block: "center", behavior: "smooth" });
            },
            setFocusMode: (on) => {
                if (editor !== null && !editor.isDestroyed) setFocusDim(editor.view, on);
            },
            continueAtEnd: () => {
                if (editor === null || editor.isDestroyed || !editor.isEditable) return;
                const last = editor.state.doc.lastChild;
                const endsEmpty = last?.type.name === "paragraph" && last.content.size === 0;
                if (endsEmpty) {
                    editor.commands.focus("end");
                    return;
                }
                editor.chain().insertContentAt(editor.state.doc.content.size, { type: "paragraph" }).focus("end").run();
            },
        }),
        [editor, fixTypography],
    );

    /** Reports focus mode's dimming, whichever way it was turned. */
    const focusMode =
        useEditorState({ editor, selector: ({ editor: instance }) => instance !== null && isFocusDimmed(instance.state) }) ??
        false;
    const focusModeRef = useRef(onFocusModeChange);
    useLayoutEffect(() => {
        focusModeRef.current = onFocusModeChange;
    });
    const reportedFocus = useRef(false);
    useEffect(() => {
        if (reportedFocus.current === focusMode) return;
        reportedFocus.current = focusMode;
        focusModeRef.current?.(focusMode);
    }, [focusMode]);

    /** Reports the images still uploading, as the count changes. */
    const uploads =
        useEditorState({
            editor,
            selector: ({ editor: instance }) => (instance === null ? 0 : pendingUploads(instance.state.doc)),
        }) ?? 0;
    const uploadsRef = useRef(onUploadsChange);
    useLayoutEffect(() => {
        uploadsRef.current = onUploadsChange;
    });
    const reportedUploads = useRef(0);
    useEffect(() => {
        if (reportedUploads.current === uploads) return;
        reportedUploads.current = uploads;
        uploadsRef.current?.(uploads);
    }, [uploads]);

    /**
     * `useEditorState` hands its selector the editor only after the first transaction (the editor
     * arrives after mount, `immediatelyRender: false`), so until then the ids come from the editor
     * directly: otherwise the post's library pictures stay blank boxes until the first keystroke.
     */
    const watchedIds = useEditorState({
        editor,
        selector: ({ editor: instance }) => (instance === null ? null : libraryImageIds(instance.state.doc)),
    });
    const idKey = watchedIds ?? (editor === null ? "" : libraryImageIds(editor.state.doc));
    const ids = useMemo(() => (idKey === "" ? [] : idKey.split(",").map(Number)), [idKey]);
    const rows = useMediaMapByIds(ids);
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
            {
                id: "gallery",
                label: t("blocks.gallery.label"),
                Icon: Images,
                run: () => setGalleryJob({ key: nextJob(), mode: "insert" }),
            },
            {
                id: "embed",
                label: t("blocks.embed.label"),
                Icon: SquarePlay,
                run: () => setEmbedJob({ key: nextJob(), mode: "insert" }),
            },
            { id: "productCard", label: t("blocks.productCard.label"), Icon: ShoppingBag, run: (e) => insertProductCard(e) },
            { id: "productGrid", label: t("blocks.productGrid.label"), Icon: LayoutGrid, run: (e) => insertProductGrid(e) },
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

    const tools = useMemo<ToolbarBlock[]>(
        () => [{ id: "typography", label: t("typography.fix"), Icon: Wand2, run: () => fixTypography() }],
        [t, fixTypography],
    );

    const overlay = useCallback(
        ({ container, pickImage }: EditorOverlayApi) =>
            editor === null || readOnly ? null : (
                <>
                    <BlockGutter editor={editor} container={container} dir={dir} handlersRef={gutterKeys} />
                    <SlashMenuView
                        editor={editor}
                        container={container}
                        handlersRef={slashKeys}
                        actions={{
                            pickImage,
                            pickEmbed: () => setEmbedJob({ key: nextJob(), mode: "insert" }),
                            pickGallery: () => setGalleryJob({ key: nextJob(), mode: "insert" }),
                        }}
                    />
                </>
            ),
        [editor, readOnly, dir, gutterKeys, slashKeys],
    );

    const contentLocale = dir === "ltr" ? "en" : "fa";
    /** The reading time, once there is something to read (an empty post never reads «۱ دقیقه مطالعه»). */
    const footer = useCallback(
        ({ words }: { words: number }) =>
            words === 0 ? null : (
                <span className="tabular-nums">
                    {t("readingTime", { minutes: formatNumber(postReadingMinutes(words, contentLocale), locale) })}
                </span>
            ),
        [t, contentLocale, locale],
    );

    const blocksUi = useMemo<PostBlocksUi>(
        () => ({
            replaceEmbed: (pos) => {
                const node = editor?.state.doc.nodeAt(pos);
                if (node?.type.name !== "embed") return;
                const { provider, id } = node.attrs as { provider: EmbedTarget["provider"] | null; id: string | null };
                const url = provider !== null && id !== null ? embedPageUrl(provider, id) : "";
                setEmbedJob({ key: nextJob(), mode: "replace", pos, url });
            },
            addGalleryImages: (pos) => {
                const node = editor?.state.doc.nodeAt(pos);
                if (node?.type.name !== "gallery") return;
                setGalleryJob({ key: nextJob(), mode: "add", pos });
            },
        }),
        [editor],
    );

    const submitEmbed = (job: EmbedJob, target: EmbedTarget) => {
        setEmbedJob(null);
        if (editor === null) return;
        if (job.mode === "insert") insertEmbed(editor, target);
        else replaceEmbed(editor, job.pos, target);
    };

    const submitGallery = (job: GalleryJob, selection: AdminMedia | AdminMedia[], current: Editor | null) => {
        setGalleryJob(null);
        if (current === null) return;
        const picks = galleryPicks(selection);
        if (job.mode === "insert") insertGallery(current, picks);
        else addGalleryImages(current, job.pos, picks);
    };

    return (
        <PostBlocksUiContext.Provider value={blocksUi}>
            <EditorFrame
                chrome={chrome}
                editor={editor}
                dir={dir}
                minHeightClass={minHeightClass}
                linkCodec={POST_LINK_CODEC}
                blocks={blocks}
                tools={tools}
                imageSrc={imageSrc}
                imageTextCaps={IMAGE_TEXT_CAPS}
                footer={footer}
                readOnly={readOnly}
                toolbarCollapsed={focusMode}
                overlay={overlay}
                variant="document"
                toolbarHost={toolbarHost}
                footerHost={footerHost}
            />
            <OverlayTarget target={embedJob} identity={(job) => job.key}>
                {(job, { open }) => (
                    <EmbedDialog
                        open={open}
                        mode={job.mode}
                        initialUrl={job.mode === "replace" ? job.url : ""}
                        onClose={() => setEmbedJob(null)}
                        onSubmit={(target) => submitEmbed(job, target)}
                    />
                )}
            </OverlayTarget>
            {/** Mounted on first use only: the picker queries the library as soon as it renders. */}
            <OverlayTarget target={galleryJob} identity={(job) => job.key}>
                {(job, { open }) => (
                    <MediaPicker
                        open={open}
                        mode="multiple"
                        accept="image"
                        value={[]}
                        title={t("blocks.gallery.pickTitle")}
                        onOpenChange={(next) => {
                            if (!next) setGalleryJob(null);
                        }}
                        onSelect={(selection) => submitGallery(job, selection, editor)}
                    />
                )}
            </OverlayTarget>
        </PostBlocksUiContext.Provider>
    );
}
