"use client";

import { POST_FIELD_MAX } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import { type Ref, useImperativeHandle, useLayoutEffect, useRef } from "react";

import { cn } from "#/lib/utils";

export interface TitleFieldHandle {
    focus: (position?: "start" | "end") => void;
}

/**
 * The post title, the document's first line (blog spec §5.3): a borderless, auto-growing `textarea` at 32px that never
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
        node.style.height = "auto";
        node.style.height = `${node.scrollHeight}px`;
    }, [value]);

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
                "w-full resize-none overflow-hidden border-0 bg-transparent p-0 font-semibold text-[2rem] text-foreground-heading leading-[1.4] outline-none placeholder:text-faint",
                "focus-visible:outline-none",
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
