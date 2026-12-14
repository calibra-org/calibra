"use client";

import { useEditor } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef } from "react";

import { CONTENT_CLASS, EditorFrame, useEditorChrome } from "#/components/ui/rich-text/core/editor-frame";
import { cleanPastedHtml } from "#/components/ui/rich-text/core/paste";
import { sanitizeRichText } from "#/components/ui/rich-text/core/sanitize";
import { buildDescriptionExtensions, descriptionHtml } from "#/components/ui/rich-text/presets/description";
import { cn } from "#/lib/utils";

/**
 * Sanitizes editor-produced HTML before it leaves the form (see `rich-text/core/sanitize.ts` for the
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
 * The admin's rich-text editor (the product description). Tiptap v3, loaded lazily through
 * `LazyRichTextEditor`. Stores sanitized HTML in the contract of `rich-text/core/model.ts`, built from the description preset
 * (`rich-text/presets/description.ts`) on the shared core (`rich-text/core/`); the box around the
 * text is the core's `EditorFrame`.
 *
 * - A grouped toolbar that sticks under the record header while any part of the box is on screen,
 *   with tooltips + shortcuts, folding into «بیشتر» on narrow widths (`rich-text/core/toolbar.tsx`).
 * - Contextual bubble menus: text formatting, image size / place / alt / replace / remove, table
 *   rows / columns / header (`rich-text/core/bubble-menus.tsx`).
 * - Images from the media library (the shared `MediaPicker`, alt text required) or uploaded through
 *   the library's own upload — also by drag-and-drop and paste — with a placeholder while each
 *   file uploads; bytes are never inlined (`rich-text/core/use-image-uploads.ts`).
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
    const chrome = useEditorChrome();

    /**
     * The last value this editor emitted. When it comes straight back through `value` it is our
     * own echo, so the sync effect skips it instead of serializing the whole document a second
     * time per keystroke; only a genuinely external value (form reset, server reload) reaches
     * `setContent`.
     */
    const lastEmittedRef = useRef<string | null>(null);
    const onChangeRef = useRef(onChange);

    const editor = useEditor({
        extensions: buildDescriptionExtensions({ placeholder: placeholder ?? t("placeholder"), dir: textDir, keys: chrome.keys }),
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
            ...chrome.editorProps,
        },
        onUpdate: ({ editor: instance }) => {
            const html = descriptionHtml(instance);
            lastEmittedRef.current = html;
            onChangeRef.current(html);
        },
        immediatelyRender: false,
    });

    useLayoutEffect(() => {
        onChangeRef.current = onChange;
    });

    useEffect(() => {
        if (!editor) return;
        if (value === lastEmittedRef.current) return;
        lastEmittedRef.current = null;
        const current = descriptionHtml(editor);
        if (current !== value) editor.commands.setContent(value, { emitUpdate: false });
    }, [value, editor]);

    return (
        <EditorFrame
            chrome={chrome}
            editor={editor}
            dir={textDir}
            minHeightClass={minHeightClass}
            maxHeightClass={maxHeightClass}
        />
    );
}
