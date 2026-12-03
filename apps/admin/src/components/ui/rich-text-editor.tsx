"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import { type ChangeEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { MediaPicker } from "#/components/media-picker";
import { BubbleMenus } from "#/components/ui/rich-text/bubble-menus";
import { RichTextUiContext } from "#/components/ui/rich-text/context";
import { buildExtensions, type EditorKeyHandlers } from "#/components/ui/rich-text/extensions";
import { type ImageDetails, ImageDetailsDialog } from "#/components/ui/rich-text/image-dialog";
import {
    findUploadedImage,
    type ImageAttrs,
    imageFilesOf,
    insertImage,
    pendingUploads,
} from "#/components/ui/rich-text/image-node";
import { DEFAULT_IMAGE_ALIGN, DEFAULT_IMAGE_SIZE } from "#/components/ui/rich-text/model";
import { cleanPastedHtml, plainTextToHtml } from "#/components/ui/rich-text/paste";
import { sanitizeRichText } from "#/components/ui/rich-text/sanitize";
import { countText, EMPTY_UI_STATE, readUiState } from "#/components/ui/rich-text/state";
import { focusToolbar, Toolbar } from "#/components/ui/rich-text/toolbar";
import { useImageUploads } from "#/components/ui/rich-text/use-image-uploads";
import { toast } from "#/components/ui/toast";
import { formatNumber } from "#/lib/format";
import type { AdminMedia } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * Sanitizes editor-produced HTML before it leaves the form (see `rich-text/sanitize.ts` for the
 * allowlist). Kept under its old name for callers outside the editor.
 */
export const sanitizeProductHtml = sanitizeRichText;

export interface RichTextEditorProps {
    value: string;
    onChange: (html: string) => void;
    placeholder?: string;
    /** `auto` lets the content pick its direction (an empty editor follows the page). */
    dir?: "ltr" | "rtl" | "auto";
    /** Height of the empty text area; the box grows with its content and the page scrolls. */
    minHeightClass?: string;
    /** Caps the text area (it then scrolls inside the box). Off by default: long descriptions use the page. */
    maxHeightClass?: string;
    /** `id` of the text area, for a `<label htmlFor>`. */
    id?: string;
}

/**
 * Element styles for the editable surface. The admin doesn't ship `@tailwindcss/typography`, and
 * Tailwind's preflight resets headings, list markers, quotes and tables to plain text — without
 * these the toolbar would apply a node that looks like nothing happened. They mirror the
 * storefront's rich-text CSS closely enough that the merchant sees the shape the shopper will.
 */
const CONTENT_CLASS = cn(
    "max-w-none px-4 py-3 text-body text-foreground leading-relaxed focus:outline-none",
    "[&_p]:my-2 [&_strong]:font-semibold [&_u]:underline-offset-2 [&_s]:text-muted-foreground",
    "[&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:font-semibold [&_h2]:text-page [&_h2]:leading-snug",
    "[&_h3]:mt-4 [&_h3]:mb-1.5 [&_h3]:font-semibold [&_h3]:text-heading [&_h3]:leading-snug",
    "[&_h4]:mt-3 [&_h4]:mb-1 [&_h4]:font-semibold [&_h4]:text-body [&_h4]:leading-snug",
    "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:ps-5",
    "[&_li]:my-0.5 [&_li_p]:my-0 [&_li]:marker:text-muted-foreground",
    "[&_blockquote]:my-3 [&_blockquote]:border-border-strong [&_blockquote]:border-s-2 [&_blockquote]:ps-3 [&_blockquote]:text-muted-foreground",
    "[&_a]:text-link [&_a]:underline [&_a]:underline-offset-2",
    "[&_code]:rounded-sm [&_code]:bg-inset [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.9em]",
    "[&_hr]:my-5 [&_hr]:border-border [&_hr.ProseMirror-selectednode]:border-ring",
    "[&_.tableWrapper]:my-3 [&_.tableWrapper]:overflow-x-auto",
    "[&_table]:w-full [&_table]:border-collapse [&_table]:text-ui",
    "[&_td]:relative [&_td]:min-w-20 [&_td]:border [&_td]:border-border [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:align-top",
    "[&_th]:relative [&_th]:min-w-20 [&_th]:border [&_th]:border-border [&_th]:bg-inset [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-start [&_th]:align-top [&_th]:font-semibold",
    "[&_td_p]:my-0 [&_th_p]:my-0",
    "[&>*:first-child]:mt-0",
);

/** Toolbar stickiness: under the record page's sticky header (`--record-header-height`, set by `RecordHeader`). */
const STICKY_TOOLBAR =
    "sticky top-[calc(var(--record-header-height,1rem)-1rem)] md:top-[calc(var(--record-header-height,1.25rem)-1.25rem)]";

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
 * The admin's rich-text editor (the product description). Tiptap v3, loaded lazily through
 * `LazyRichTextEditor`. Stores sanitized HTML in the contract of `rich-text/model.ts`.
 *
 * - A grouped toolbar that sticks under the record header while any part of the box is on screen,
 *   with tooltips + shortcuts, folding into «بیشتر» on narrow widths (`rich-text/toolbar.tsx`).
 * - Contextual bubble menus: text formatting, image size / place / alt / replace / remove, table
 *   rows / columns / header (`rich-text/bubble-menus.tsx`).
 * - Images from the media library (the shared `MediaPicker`, alt text required) or uploaded through
 *   the library's own upload — also by drag-and-drop and paste — with a placeholder while each
 *   file uploads; bytes are never inlined (`rich-text/use-image-uploads.ts`).
 * - Tables with a size picker; logical alignment; paste cleaning for Word / Google Docs / the web
 *   and paste-as-plain-text; word and character count; a fullscreen focus mode (Esc leaves it).
 *
 * The Persian default direction means the editor mounts with `dir="rtl"`; pass `dir="ltr"` from the
 * English tab. Tiptap v3 doesn't re-render the host on every transaction, so the toolbar state
 * subscribes through `useEditorState`; the toolbar renders (disabled) before the editor mounts so
 * the box doesn't grow when it does.
 */
export function RichTextEditor({
    value,
    onChange,
    placeholder,
    dir = "rtl",
    minHeightClass = "min-h-44",
    maxHeightClass,
    id,
}: RichTextEditorProps) {
    const t = useTranslations("RichTextEditor");
    const locale = useLocale() as "fa" | "en";
    const textDir: "ltr" | "rtl" = dir === "auto" ? (locale === "fa" ? "rtl" : "ltr") : dir;

    /**
     * The last value this editor emitted. When it comes straight back through `value` it is our
     * own echo, so the sync effect skips it instead of serializing the whole document a second
     * time per keystroke; only a genuinely external value (form reset, server reload) reaches
     * `setContent`.
     */
    const lastEmittedRef = useRef<string | null>(null);
    const onChangeRef = useRef(onChange);

    const frameRef = useRef<HTMLDivElement>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [linkOpen, setLinkOpen] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [picker, setPicker] = useState<PickerTarget | null>(null);
    const [details, setDetails] = useState<DetailsTarget | null>(null);
    const [scrollTarget, setScrollTarget] = useState<HTMLElement | null>(null);

    const fullscreenRef = useRef(false);
    const uploadRef = useRef<(files: File[], at?: number) => number>(() => 0);
    /** Built once: the editor's keymap and DOM handlers call through it to the current component. */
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

    const editor = useEditor({
        extensions: buildExtensions({ placeholder: placeholder ?? t("placeholder"), dir: textDir, keys }),
        content: value,
        editorProps: {
            attributes: {
                class: cn(CONTENT_CLASS, minHeightClass),
                dir: textDir,
                role: "textbox",
                "aria-multiline": "true",
                "aria-label": t("contentLabel"),
                ...(id === undefined ? {} : { id }),
            },
            transformPastedHTML: cleanPastedHtml,
            handlePaste: (_view, event) => {
                const files = imageFilesOf(event.clipboardData?.files);
                if (files.length === 0) return false;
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
        },
        onUpdate: ({ editor: instance }) => {
            const html = instance.isEmpty ? "" : sanitizeRichText(instance.getHTML());
            lastEmittedRef.current = html;
            onChangeRef.current(html);
        },
        immediatelyRender: false,
    });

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
        onChangeRef.current = onChange;
        fullscreenRef.current = fullscreen;
        uploadRef.current = uploadFiles;
    });

    const selected = useEditorState({ editor, selector: ({ editor: instance }) => readUiState(instance) }) ?? EMPTY_UI_STATE;
    /**
     * `ready` follows the instance itself: the selector only re-runs on a transaction, and its first
     * snapshot can come from the instance React's dev double-mount already destroyed, which would
     * leave the toolbar disabled until the first keystroke.
     */
    const ready = editor !== null && !editor.isDestroyed;
    const state = useMemo(
        () => (selected.ready === ready ? selected : { ...selected, ready, canFormat: ready && !selected.imageSelected }),
        [selected, ready],
    );
    const stats = useEditorState({
        editor,
        selector: ({ editor: instance }) => {
            if (instance === null) return { words: 0, characters: 0, uploads: 0 };
            const { doc } = instance.state;
            return { ...countText(doc.textBetween(0, doc.content.size, "\n", " ")), uploads: pendingUploads(doc) };
        },
    }) ?? { words: 0, characters: 0, uploads: 0 };

    useEffect(() => {
        if (!editor) return;
        if (value === lastEmittedRef.current) return;
        lastEmittedRef.current = null;
        const current = editor.isEmpty ? "" : sanitizeRichText(editor.getHTML());
        if (current !== value) editor.commands.setContent(value, { emitUpdate: false });
    }, [value, editor]);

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
            if (editor === null) return;
            const node = editor.state.doc.nodeAt(pos);
            if (node?.type.name !== "image") return;
            const attrs = node.attrs as ImageAttrs;
            if (attrs.src === null || attrs.uploadId !== null) return;
            setDetails({
                key: `edit-${nextDialogKey()}`,
                mode: "edit",
                pos,
                initial: { src: attrs.src, alt: attrs.alt ?? "", caption: attrs.caption, size: attrs.size, align: attrs.align },
            });
        },
        [editor, setDetails],
    );

    const ui = useMemo(() => ({ editImage: openDetails }), [openDetails]);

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
        if (editor === null) return;
        const attrs = { alt: next.alt, caption: next.caption, size: next.size, align: next.align };
        if (target.mode === "insert") {
            insertImage(editor, { url: target.media.url, width: target.media.width, height: target.media.height }, attrs);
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

    const pastePlain = useCallback(async () => {
        if (editor === null) return;
        try {
            const text = await navigator.clipboard.readText();
            const html = plainTextToHtml(text);
            if (html !== "") editor.chain().focus().insertContent(html).run();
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

    return (
        <RichTextUiContext.Provider value={ui}>
            <div
                ref={frameRef}
                data-slot="rich-text-editor"
                data-fullscreen={fullscreen || undefined}
                className={cn(
                    "rounded-md border border-border bg-card dark:border-input dark:bg-field",
                    "focus-within:border-ring focus-within:ring-[3px] focus-within:ring-focus-halo",
                    fullscreen && "fixed inset-0 z-(--z-overlay) flex flex-col rounded-none border-0 focus-within:ring-0",
                )}
            >
                {fullscreen && <h2 className="sr-only">{t("fullscreen")}</h2>}
                <Toolbar
                    editor={editor}
                    state={state}
                    dir={textDir}
                    linkOpen={linkOpen}
                    onLinkOpenChange={setLinkOpen}
                    onPickImage={pickImage}
                    onUploadImage={chooseFile}
                    onPastePlain={pastePlain}
                    fullscreen={fullscreen}
                    onToggleFullscreen={toggleFullscreen}
                    toolbarRef={toolbarRef}
                    className={cn(
                        "z-10 border-border border-b bg-card dark:bg-field",
                        fullscreen ? "shrink-0 px-3" : cn(STICKY_TOOLBAR, "rounded-t-md"),
                    )}
                />
                <div
                    ref={bodyRef}
                    className={cn(
                        fullscreen ? "min-h-0 flex-1 overflow-y-auto" : maxHeightClass && cn(maxHeightClass, "overflow-y-auto"),
                    )}
                >
                    <div className={cn(fullscreen && "mx-auto w-full max-w-3xl py-6")}>
                        {editor ? (
                            <EditorContent editor={editor} />
                        ) : (
                            <div className={cn("px-4 py-3", minHeightClass)} aria-hidden="true" />
                        )}
                    </div>
                </div>
                <div className="flex min-h-8 items-center gap-3 border-border-subtle border-t px-3 py-1 text-faint text-meta">
                    <span aria-live="polite" className="tabular-nums">
                        {t("count", { words: numbers(stats.words), characters: numbers(stats.characters) })}
                    </span>
                    {stats.uploads > 0 && (
                        <output className="text-muted-foreground">
                            {t("uploadingCount", { count: stats.uploads, number: numbers(stats.uploads) })}
                        </output>
                    )}
                    <span className="ms-auto hidden sm:inline">{t("dropHint")}</span>
                </div>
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
                    dir={textDir}
                    scrollTarget={scrollTarget}
                    onLink={openLink}
                    onEditImage={openDetails}
                    onReplaceImage={replaceImage}
                />
            )}
            {/** Mounted on first use only: the picker queries the library as soon as it renders. */}
            <OverlayTarget target={picker}>
                {(target, { open }) => (
                    <MediaPicker
                        open={open}
                        mode="single"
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
                        dir={textDir}
                        onClose={() => setDetails(null)}
                        onSubmit={(next) => submitDetails(target, next)}
                    />
                )}
            </OverlayTarget>
        </RichTextUiContext.Provider>
    );
}
