"use client";

import { POST_FIELD_MAX } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";

import { cn } from "#/lib/utils";

/** Resets a textarea to one row, then gives it its content's height. */
function fitHeight(node: HTMLTextAreaElement): void {
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
}

export interface TitleFieldHandle {
    focus: (position?: "start" | "end") => void;
}

/**
 * The post title, the document's first line (blog spec §5.3): a borderless, auto-growing `textarea` at 32px (26px on phones) that never
 * holds a line break. Enter moves the caret into the body (⌘⏎ is left to the publish shortcut); a pasted line break becomes a space. The
 * placeholder title of a fresh post is selected on first focus, so typing replaces it.
 */
export function TitleField({
    value,
    onChange,
    onEnter,
    readOnly = false,
    dir,
    placeholderTitle,
    ref,
}: {
    value: string;
    onChange: (next: string) => void;
    /** Enter (or ArrowDown at the end): focus the body. */
    onEnter: () => void;
    readOnly?: boolean;
    dir?: "rtl" | "ltr";
    /** The title a new post was created with: selected on focus so the first keystroke replaces it. */
    placeholderTitle?: string;
    ref?: Ref<TitleFieldHandle>;
}) {
    const t = useTranslations("PostEditor");
    const area = useRef<HTMLTextAreaElement>(null);

    useImperativeHandle(ref, () => ({
        focus: (position = "end") => {
            const node = area.current;
            if (node === null) return;
            node.focus();
            const at = position === "start" ? 0 : node.value.length;
            node.setSelectionRange(at, at);
        },
    }));

    /** Grow with the text: reset to one row, then take the content's height. */
    useLayoutEffect(() => {
        const node = area.current;
        if (node === null) return;
        fitHeight(node);
    }, [value]);

    /**
     * Re-fit when the column's width changes (the inspector or focus mode toggles, the window
     * resizes): a title that wrapped at 576px may fit one line at 704px. Only a width change
     * re-measures, so the height this sets never feeds back into the observer.
     */
    useEffect(() => {
        const node = area.current;
        if (node === null || typeof ResizeObserver === "undefined") return;
        let width = node.clientWidth;
        const observer = new ResizeObserver(() => {
            if (node.clientWidth === width) return;
            width = node.clientWidth;
            fitHeight(node);
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    /** A fresh post's stand-in title reads as a placeholder until it is replaced. */
    const standIn = placeholderTitle !== undefined && value === placeholderTitle;

    return (
        <textarea
            ref={area}
            rows={1}
            dir={dir}
            value={value}
            readOnly={readOnly}
            maxLength={POST_FIELD_MAX.title}
            placeholder={t("titlePlaceholder")}
            aria-label={t("titleLabel")}
            className={cn(
                "w-full resize-none overflow-hidden border-0 bg-transparent p-0 font-semibold text-[1.625rem] text-foreground-heading leading-[1.4] outline-none placeholder:text-faint md:text-[2rem]",
                "focus-visible:outline-none",
                standIn && "text-faint",
            )}
            onFocus={(event) => {
                if (placeholderTitle !== undefined && event.currentTarget.value === placeholderTitle) {
                    event.currentTarget.select();
                }
            }}
            onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))}
            onKeyDown={(event) => {
                /** ⌘⏎ is the screen's publish shortcut, not a way into the body. */
                if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
                const node = event.currentTarget;
                const atEnd = node.selectionStart === node.value.length && node.selectionEnd === node.value.length;
                if (event.key === "Enter" || (event.key === "ArrowDown" && atEnd)) {
                    event.preventDefault();
                    onEnter();
                }
            }}
            data-testid="post-title"
        />
    );
}
