"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import type { EditorView } from "@tiptap/pm/view";
import { type Editor, EditorContent, useEditorState } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import {
    type ChangeEvent,
    type ReactNode,
    type RefObject,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { createPortal } from "react-dom";

import { MediaPicker } from "#/components/media-picker";
import { toast } from "#/components/ui/toast";
import { formatNumber } from "#/lib/format";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

import { BubbleMenus } from "./bubble-menus";
import { RichTextUiContext } from "./context";
import type { EditorKeyHandlers } from "./extensions";
import { type ImageDetails, ImageDetailsDialog, type ImageTextCaps } from "./image-dialog";
import { findUploadedImage, type ImageAttrs, imageFilesOf, insertImage, pendingUploads } from "./image-node";
import type { LinkCodec } from "./link-codec";
import { DEFAULT_IMAGE_ALIGN, DEFAULT_IMAGE_SIZE } from "./model";
import { clipboardHtmlHasText, plainTextToHtml } from "./paste";
import { countText, EMPTY_UI_STATE, readUiState } from "./state";
import { focusToolbar, Toolbar, type ToolbarBlock } from "./toolbar";
import { useImageUploads } from "./use-image-uploads";

/**
 * Element styles for the editable surface. The admin doesn't ship `@tailwindcss/typography`, and
 * Tailwind's preflight resets headings, list markers, quotes and tables to plain text — without
 * these the toolbar would apply a node that looks like nothing happened. They mirror the
 * storefront's rich-text CSS closely enough that the merchant sees the shape the shopper will.
 * The rules are plain CSS in `globals.css` (`.rich-text-content`): as `[&_h2]:…` utilities they
 * cost the admin stylesheet several KB of long selectors.
 */
export const CONTENT_CLASS = "rich-text-content";

/** Toolbar stickiness: under the record page's sticky header (`--record-header-height`, set by `RecordHeader`). */
const STICKY_TOOLBAR =
    "sticky top-[calc(var(--record-header-height,1rem)-1rem)] md:top-[calc(var(--record-header-height,1.25rem)-1.25rem)]";

/**
 * The reading measure of a `document` frame: its toolbar and its fullscreen text line up on it. The
 * host page sets `--doc-measure` once (the post canvas), so its title and body share the same edges.
 */
const DOC_MEASURE = "max-w-[var(--doc-measure,44rem)]";

/** Keys for the image dialog's openings (each opening remounts it, so its form re-seeds). */
let dialogSequence = 0;
function nextDialogKey(): number {
    dialogSequence += 1;
    return dialogSequence;
}

/**
 * The image dialog's job: place a library pick, or edit an image already in the text — found by
 * its position, or by the upload it came from (positions move while that file uploads).
 */
type DetailsTarget =
    | { key: string; mode: "insert"; media: AdminMedia; initial: ImageDetails }
    | { key: string; mode: "edit"; pos: number; initial: ImageDetails }
    | { key: string; mode: "upload"; fileId: string; initial: ImageDetails };

/** Where the media picker's choice goes. */
type PickerTarget = { mode: "insert" } | { mode: "replace"; pos: number };

/** The nearest scrolling ancestor (the shell's `<main>`). */
function scrollParent(element: HTMLElement | null): HTMLElement | null {
    let node = element?.parentElement ?? null;
    while (node !== null) {
        const { overflowY } = getComputedStyle(node);
        if (overflowY === "auto" || overflowY === "scroll") return node;
        node = node.parentElement;
    }
    return null;
}

/**
 * The parts of an editor that exist before tiptap does: the key map's handlers, the paste / drop
 * handlers for image files, and the state the frame and the key map share (link popover,
 * fullscreen, the toolbar element). A preset's editor component calls this, builds its editor with
 * {@link EditorChrome.keys} and {@link EditorChrome.editorProps}, and renders {@link EditorFrame}.
 */
export interface EditorChrome {
    /** Built once: the editor's keymap calls through it to the current component. */
    keys: { current: EditorKeyHandlers };
    /** `editorProps` handlers that send dropped and pasted image files to the uploads. */
    editorProps: {
        handlePaste: (view: EditorView, event: ClipboardEvent) => boolean;
        handleDrop: (view: EditorView, event: DragEvent, slice: unknown, moved: boolean) => boolean;
    };
    linkOpen: boolean;
    setLinkOpen: (next: boolean) => void;
    fullscreen: boolean;
    setFullscreen: (next: boolean | ((current: boolean) => boolean)) => void;
    toolbarRef: RefObject<HTMLDivElement | null>;
    /** Set by the frame once the editor exists. */
    uploadRef: { current: (files: File[], at?: number) => number };
    fullscreenRef: { current: boolean };
}

export function useEditorChrome(): EditorChrome {
    const toolbarRef = useRef<HTMLDivElement>(null);
    const [linkOpen, setLinkOpen] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const fullscreenRef = useRef(false);
    const uploadRef = useRef<(files: File[], at?: number) => number>(() => 0);
    const [keys] = useState<{ current: EditorKeyHandlers }>(() => ({
        current: {
            link: () => setLinkOpen(true),
            focusToolbar: () => focusToolbar(toolbarRef.current),
            escape: () => {
                if (!fullscreenRef.current) return false;
                setFullscreen(false);
                return true;
            },
        },
    }));
    const [editorProps] = useState<EditorChrome["editorProps"]>(() => ({
        handlePaste: (_view, event) => {
            const files = imageFilesOf(event.clipboardData?.files);
            if (files.length === 0) return false;
            /** Word's picture of the copied text rides along with the HTML: paste the text. */
            if (clipboardHtmlHasText(event.clipboardData?.getData("text/html") ?? "")) return false;
            event.preventDefault();
            uploadRef.current(files);
            return true;
        },
        handleDrop: (view, event, _slice, moved) => {
            if (moved) return false;
            const files = imageFilesOf(event.dataTransfer?.files);
            if (files.length === 0) return false;
            event.preventDefault();
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
            uploadRef.current(files, at);
            return true;
        },
    }));
    return { keys, editorProps, linkOpen, setLinkOpen, fullscreen, setFullscreen, toolbarRef, uploadRef, fullscreenRef };
}

export interface EditorFrameProps {
    chrome: EditorChrome;
    editor: Editor | null;
    dir: "ltr" | "rtl";
    /** Height of the empty text area; the box grows with its content and the page scrolls. */
    minHeightClass: string;
    /** Caps the text area (it then scrolls inside the box). */
    maxHeightClass?: string;
    /** The preset's link storage (default: the description's plain href). */
    linkCodec?: LinkCodec;
    /** The preset's own blocks in the toolbar's «بلوک» menu. */
    blocks?: readonly ToolbarBlock[];
    /** The preset's commands on the whole text, at the end of the toolbar's «بیشتر». */
    tools?: readonly ToolbarBlock[];
    /** The address of an image that stores only a media id (see `RichTextUi.imageSrc`). */
    imageSrc?: (attrs: Record<string, unknown>) => string | null;
    /** Caps on an image's alt text and caption (the post's server caps); none for the description. */
    imageTextCaps?: ImageTextCaps;
    /** Extra facts in the footer after the word count (the post's reading time). */
    footer?: (counts: { words: number; characters: number }) => ReactNode;
    /** The text can't change (a trashed post): the toolbar stays disabled. */
    readOnly?: boolean;
    /**
     * The sticky toolbar steps aside (a post's focus mode): formatting goes through the bubble menu
     * and blocks through the slash menu. The toolbar comes back while the link popover is open,
     * because the popover hangs off its link button.
     */
    toolbarCollapsed?: boolean;
    /**
     * The preset's own chrome over the text (the post's slash menu and block gutter), placed in a
     * positioned box around the text so it scrolls with it.
     */
    overlay?: (api: EditorOverlayApi) => ReactNode;
    /**
     * `box` (default): the bordered editor box with its toolbar strip and count footer (a product or
     * page description). `document`: no box at all — the text sits on the page as the document
     * itself, the toolbar is a slim bar with a hairline under it (in {@link toolbarHost} when given),
     * and the counts go to {@link footerHost} instead of a footer strip (a blog post).
     */
    variant?: "box" | "document";
    /** `document` only: where the sticky toolbar renders (a bar the page places above its title). */
    toolbarHost?: HTMLElement | null;
    /** `document` only: where the word count, the preset's facts and the upload count render (the page header's meta line). */
    footerHost?: HTMLElement | null;
}

/** What a preset's overlay gets from the frame. */
export interface EditorOverlayApi {
    /** The positioned box around the text: overlay coordinates are relative to it. */
    container: HTMLElement;
    /** Opens the media picker to insert an image at the selection. */
    pickImage: () => void;
}

/**
 * The editor frame every preset shares: the grouped sticky toolbar, the text (in fullscreen too), the
 * counts, the bubble menus, the media picker and the image details dialog, and the file uploads
 * behind drop / paste / the toolbar. A `box` (the description) draws it all in one bordered box; a
 * `document` (the blog post) puts the text straight on the page. The preset owns the tiptap instance
 * and what it stores.
 */
export function EditorFrame({
    chrome,
    editor,
    dir,
    minHeightClass,
    maxHeightClass,
    linkCodec,
    blocks,
    tools,
    imageSrc,
    imageTextCaps,
    footer,
    readOnly = false,
    toolbarCollapsed = false,
    overlay,
    variant = "box",
    toolbarHost,
    footerHost,
}: EditorFrameProps) {
    const t = useTranslations("RichTextEditor");
    const { linkOpen, setLinkOpen, fullscreen, setFullscreen, toolbarRef, uploadRef, fullscreenRef } = chrome;
    const locale = useLocale() as "fa" | "en";
    const frameRef = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [picker, setPicker] = useState<PickerTarget | null>(null);
    const [details, setDetails] = useState<DetailsTarget | null>(null);
    const [scrollTarget, setScrollTarget] = useState<HTMLElement | null>(null);
    const [overlayRoot, setOverlayRoot] = useState<HTMLDivElement | null>(null);

    const askAltForUpload = useCallback(
        (fileId: string, preview: string) =>
            setDetails({
                key: `upload-${nextDialogKey()}`,
                mode: "upload",
                fileId,
                initial: { src: preview, alt: "", caption: "", size: DEFAULT_IMAGE_SIZE, align: DEFAULT_IMAGE_ALIGN },
            }),
        [setDetails],
    );
    const uploadFiles = useImageUploads(editor, askAltForUpload);
    useLayoutEffect(() => {
        fullscreenRef.current = fullscreen;
        uploadRef.current = uploadFiles;
    });

    const selected = useEditorState({ editor, selector: ({ editor: instance }) => readUiState(instance) }) ?? EMPTY_UI_STATE;
    /**
     * `ready` follows the instance itself: the selector only re-runs on a transaction, and its first
     * snapshot can come from the instance React's dev double-mount already destroyed, which would
     * leave the toolbar disabled until the first keystroke.
     */
    const ready = editor !== null && !editor.isDestroyed && !readOnly;
    const state = useMemo(
        () => (selected.ready === ready ? selected : { ...selected, ready, canFormat: ready && !selected.imageSelected }),
        [selected, ready],
    );
    /**
     * The counts read the live `editor` prop, not the snapshot's: the snapshot keeps the instance it
     * was first taken with (none, before the editor mounts) until a transaction, so a post that opens
     * read «۰ واژه» until the first click.
     */
    const stats = useEditorState({
        editor,
        selector: () => {
            const instance = editor !== null && !editor.isDestroyed ? editor : null;
            if (instance === null) return { words: 0, characters: 0, uploads: 0 };
            const { doc } = instance.state;
            return { ...countText(doc.textBetween(0, doc.content.size, "\n", " ")), uploads: pendingUploads(doc) };
        },
    }) ?? { words: 0, characters: 0, uploads: 0 };

    /** The bubble menus follow whatever scrolls: `<main>`, or the fullscreen body. */
    useEffect(() => {
        setScrollTarget(fullscreen ? bodyRef.current : scrollParent(frameRef.current));
    }, [fullscreen]);

    /** Entering or leaving fullscreen keeps the caret where it was and puts the focus back in the text. */
    const wasFullscreen = useRef(fullscreen);
    useEffect(() => {
        if (editor === null || wasFullscreen.current === fullscreen) return;
        wasFullscreen.current = fullscreen;
        const frame = requestAnimationFrame(() => editor.commands.focus(undefined, { scrollIntoView: true }));
        return () => cancelAnimationFrame(frame);
    }, [fullscreen, editor]);

    const openDetails = useCallback(
        (pos: number) => {
            if (editor === null || !editor.isEditable) return;
            const node = editor.state.doc.nodeAt(pos);
            if (node?.type.name !== "image") return;
            const attrs = node.attrs as ImageAttrs;
            const src = attrs.src ?? imageSrc?.(node.attrs) ?? null;
            if (src === null || attrs.uploadId !== null) return;
            setDetails({
                key: `edit-${nextDialogKey()}`,
                mode: "edit",
                pos,
                initial: { src, alt: attrs.alt ?? "", caption: attrs.caption, size: attrs.size, align: attrs.align },
            });
        },
        [editor, setDetails, imageSrc],
    );

    const ui = useMemo(() => ({ editImage: openDetails, imageSrc }), [openDetails, imageSrc]);

    const onPicked = (target: PickerTarget, selection: AdminMedia | AdminMedia[]) => {
        const media = Array.isArray(selection) ? selection[0] : selection;
        setPicker(null);
        if (media === undefined || editor === null) return;
        if (target.mode === "replace") {
            const node = editor.state.doc.nodeAt(target.pos);
            if (node?.type.name !== "image") return;
            editor
                .chain()
                .focus()
                .command(({ tr }) => {
                    tr.setNodeMarkup(target.pos, undefined, {
                        ...node.attrs,
                        ...("media_id" in node.attrs ? { media_id: media.id } : {}),
                        src: media.url,
                        width: media.width,
                        height: media.height,
                        alt: (node.attrs as ImageAttrs).alt ?? media.alt,
                    });
                    return true;
                })
                .run();
            return;
        }
        setDetails({
            key: `insert-${nextDialogKey()}`,
            mode: "insert",
            media,
            initial: {
                src: media.url,
                alt: media.alt ?? "",
                caption: media.caption ?? "",
                size: DEFAULT_IMAGE_SIZE,
                align: DEFAULT_IMAGE_ALIGN,
            },
        });
    };

    const submitDetails = (target: DetailsTarget, next: ImageDetails) => {
        setDetails(null);
        /** ProseMirror applies a transaction from code even when the text is read-only (a trashed post). */
        if (editor === null || !editor.isEditable) return;
        const attrs = { alt: next.alt, caption: next.caption, size: next.size, align: next.align };
        if (target.mode === "insert") {
            const { media } = target;
            insertImage(editor, { url: media.url, width: media.width, height: media.height, id: media.id }, attrs);
            return;
        }
        const found =
            target.mode === "upload"
                ? findUploadedImage(editor.state.doc, target.fileId)
                : { pos: target.pos, node: editor.state.doc.nodeAt(target.pos) };
        const node = found?.node;
        if (found === null || node?.type.name !== "image") return;
        editor
            .chain()
            .focus()
            .command(({ tr }) => {
                tr.setNodeMarkup(found.pos, undefined, { ...node.attrs, ...attrs });
                return true;
            })
            .run();
    };

    /**
     * «چسباندن بدون قالب»: the clipboard's text as paragraphs, through the editor's own paste
     * pipeline, so a preset's paste rules run on it too (the post's typography fixes). The event
     * carries no clipboard data, so a lone video address stays text.
     */
    const pastePlain = useCallback(async () => {
        if (editor === null) return;
        try {
            const text = await navigator.clipboard.readText();
            const html = plainTextToHtml(text);
            if (html === "") return;
            editor.commands.focus();
            editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
        } catch {
            toast.add({ title: t("pastePlainBlocked"), timeout: 5000, data: { tone: "info" } });
        }
    }, [editor, t]);

    const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
        const files = event.target.files;
        if (files !== null) uploadFiles(Array.from(files));
        event.target.value = "";
    };

    const toggleFullscreen = useCallback(() => setFullscreen((current) => !current), [setFullscreen]);
    const pickImage = useCallback(() => setPicker({ mode: "insert" }), [setPicker]);
    const chooseFile = useCallback(() => fileInputRef.current?.click(), []);
    const replaceImage = useCallback((pos: number) => setPicker({ mode: "replace", pos }), [setPicker]);
    const openLink = useCallback(() => setLinkOpen(true), [setLinkOpen]);

    const numbers = (count: number) => formatNumber(count, locale);
    const documentMode = variant === "document";
    const collapsed = toolbarCollapsed && !linkOpen;

    const toolbar = (
        <Toolbar
            editor={editor}
            state={state}
            dir={dir}
            linkOpen={linkOpen}
            onLinkOpenChange={setLinkOpen}
            onPickImage={pickImage}
            onUploadImage={chooseFile}
            onPastePlain={pastePlain}
            fullscreen={fullscreen}
            onToggleFullscreen={toggleFullscreen}
            toolbarRef={toolbarRef}
            linkCodec={linkCodec}
            blocks={blocks}
            tools={tools}
            className={cn(
                documentMode
                    ? cn("mx-auto min-h-11 w-full px-0", DOC_MEASURE)
                    : cn(
                          "z-10 border-border border-b bg-card dark:bg-field",
                          fullscreen ? "shrink-0 px-3" : cn(STICKY_TOOLBAR, "rounded-t-md"),
                      ),
                collapsed && "hidden",
            )}
        />
    );

    /** A document's toolbar: in the page's bar, or its own slim sticky bar (fullscreen: the top of the screen). */
    const documentToolbar = (() => {
        if (!fullscreen && toolbarHost) return createPortal(toolbar, toolbarHost);
        return (
            <div
                className={cn(
                    "z-10 border-sidebar-border border-b bg-background",
                    fullscreen ? "shrink-0 px-6" : STICKY_TOOLBAR,
                    collapsed && "hidden",
                )}
            >
                {toolbar}
            </div>
        );
    })();

    const counts = (
        <>
            <span aria-live="polite" className="tabular-nums">
                {t("count", { words: numbers(stats.words), characters: numbers(stats.characters) })}
            </span>
            {footer?.({ words: stats.words, characters: stats.characters })}
            {stats.uploads > 0 && (
                <output className="text-muted-foreground">
                    {t("uploadingCount", { count: stats.uploads, number: numbers(stats.uploads) })}
                </output>
            )}
        </>
    );

    /** A document's counts: the page's meta line, or (fullscreen, which hides the page) a quiet line under the text. */
    const documentCounts = (() => {
        if (fullscreen) {
            return <div className="flex shrink-0 items-center justify-center gap-3 px-6 py-2 text-faint text-meta">{counts}</div>;
        }
        return footerHost ? createPortal(counts, footerHost) : null;
    })();

    return (
        <RichTextUiContext.Provider value={ui}>
            <div
                ref={frameRef}
                data-slot="rich-text-editor"
                data-variant={variant}
                data-fullscreen={fullscreen || undefined}
                className={cn(
                    !documentMode && [
                        "rounded-md border border-border bg-card dark:border-input dark:bg-field",
                        "focus-within:border-ring focus-within:ring-[3px] focus-within:ring-focus-halo",
                        fullscreen && "fixed inset-0 z-(--z-overlay) flex flex-col rounded-none border-0 focus-within:ring-0",
                    ],
                    documentMode && fullscreen && "fixed inset-0 z-(--z-overlay) flex flex-col bg-background",
                )}
            >
                {fullscreen && <h2 className="sr-only">{t("fullscreen")}</h2>}
                {documentMode ? documentToolbar : toolbar}
                <div
                    ref={bodyRef}
                    className={cn(
                        fullscreen ? "min-h-0 flex-1 overflow-y-auto" : maxHeightClass && cn(maxHeightClass, "overflow-y-auto"),
                    )}
                >
                    <div
                        className={cn(
                            fullscreen && !documentMode && "mx-auto w-full max-w-3xl py-6",
                            fullscreen && documentMode && "mx-auto w-full max-w-[calc(var(--doc-measure,44rem)+3rem)] px-6 py-12",
                        )}
                    >
                        {editor ? (
                            <div ref={setOverlayRoot} className="relative">
                                <EditorContent editor={editor} />
                                {overlay !== undefined && overlayRoot !== null && overlay({ container: overlayRoot, pickImage })}
                            </div>
                        ) : (
                            <div className={cn(!documentMode && "px-4 py-3", minHeightClass)} aria-hidden="true" />
                        )}
                    </div>
                </div>
                {documentMode ? (
                    documentCounts
                ) : (
                    <div className="flex min-h-8 items-center gap-3 border-border-subtle border-t px-3 py-1 text-faint text-meta">
                        {counts}
                        <span className="ms-auto hidden sm:inline">{t("dropHint")}</span>
                    </div>
                )}
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    hidden
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={onFiles}
                />
            </div>
            {editor !== null && (
                <BubbleMenus
                    editor={editor}
                    state={state}
                    dir={dir}
                    scrollTarget={scrollTarget}
                    onLink={openLink}
                    onEditImage={openDetails}
                    onReplaceImage={replaceImage}
                    toolbar={toolbarRef}
                    suspended={picker !== null || details !== null}
                />
            )}
            {/** Mounted on first use only: the picker queries the library as soon as it renders. */}
            <OverlayTarget target={picker}>
                {(target, { open }) => (
                    <MediaPicker
                        open={open}
                        mode="single"
                        accept="image"
                        value={null}
                        onOpenChange={(next) => {
                            if (!next) setPicker(null);
                        }}
                        onSelect={(selection) => onPicked(target, selection)}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={details} identity={(target) => target.key}>
                {(target, { open }) => (
                    <ImageDetailsDialog
                        open={open}
                        mode={target.mode === "insert" ? "insert" : "edit"}
                        initial={target.initial}
                        caps={imageTextCaps}
                        dir={dir}
                        onClose={() => setDetails(null)}
                        onSubmit={(next) => submitDetails(target, next)}
                    />
                )}
            </OverlayTarget>
        </RichTextUiContext.Provider>
    );
}
