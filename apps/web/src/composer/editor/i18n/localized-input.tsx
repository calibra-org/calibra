"use client";

import type { LocalizedValue, TextLocale } from "@calibra/composer";
import { Languages } from "lucide-react";
import { useTranslations } from "next-intl";
import type { KeyboardEvent, Ref } from "react";

import { cn, fieldClasses, FOCUS_RING } from "../ui";

import { useOpenTranslations } from "./context";
import type { LocalizedRule } from "./model";
import { type LocalizedTextBinding, useLocalizedText } from "./use-localized-text";

/**
 * The editor's localized text input, in three parts that every form composes the same way:
 *
 * - {@link LocalizedControl}: the `<input>` / `<textarea>` in ONE language (`dir` + `lang` follow
 *   it; the placeholder is what the shopper sees there when it is empty), with a quiet language tag
 *   at its end when another language the shop serves is still missing (it opens the translations
 *   view on this text).
 * - {@link LocalizedNote}: the line under it: the draft's problem (announced), or, when this
 *   language has no text of its own, a calm note of what shoppers see instead.
 * - {@link LocalizedInput}: both, bound with `useLocalizedText` (for compact rows: column titles,
 *   link labels, promise items, slide copy). A settings row with its own label and help line
 *   (`TextControl`) uses the hook and the two parts directly.
 *
 * No form ever shows a second-language input: translations live in the translations view.
 */

/** Where the language tag sends the merchant: this text in its section's translations. */
export interface TranslateTarget {
    sectionId: string;
    textKey: string;
}

/** The quiet "EN" tag of a text another served language still lacks. */
export function TranslationTag({
    missing,
    target,
    className,
}: {
    missing: readonly TextLocale[];
    target?: TranslateTarget;
    className?: string;
}) {
    const t = useTranslations("composer.editor.i18n");
    const open = useOpenTranslations();
    if (missing.length === 0) return null;
    const names = missing.map((locale) => t(`languages.${locale}`)).join("، ");
    const label = t("tagLabel", { languages: names });
    const content = (
        <>
            <Languages aria-hidden="true" className="size-3" />
            <span aria-hidden="true" className="font-bold tracking-wide uppercase">
                {missing.map((locale) => t(`short.${locale}`)).join(" ")}
            </span>
        </>
    );
    const classes = cn(
        "inline-flex h-5 shrink-0 items-center gap-0.5 rounded-pill border border-dashed border-border-strong px-1.5 text-caption leading-none text-muted-foreground",
        className,
    );
    if (!target) {
        return (
            <span title={label} className={classes} data-testid="translation-tag">
                <span className="sr-only">{label}</span>
                {content}
            </span>
        );
    }
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={() => open({ sectionId: target.sectionId, focus: target.textKey })}
            className={cn(classes, "hover:border-accent hover:text-accent-ink", FOCUS_RING)}
            data-testid="translation-tag"
        >
            {content}
        </button>
    );
}

export interface LocalizedControlProps {
    binding: LocalizedTextBinding;
    id?: string;
    /** The accessible name when no `<label for>` points at the control. */
    label?: string;
    multiline?: boolean;
    rows?: number;
    /** Shown when the value shows nothing in this language (the template's default, the target's name). */
    placeholder?: string | null;
    describedBy?: string;
    disabled?: boolean;
    translate?: TranslateTarget;
    /**
     * In the translations view, where the row IS the translation and the source sits beside it: no
     * missing-language tag, no fallback placeholder, no "not written yet" note (errors still show).
     */
    translating?: boolean;
    className?: string;
    inputRef?: Ref<HTMLInputElement & HTMLTextAreaElement>;
    onKeyDown?: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
    enterKeyHint?: "done" | "next" | "enter";
    testId?: string;
}

export function LocalizedControl({
    binding,
    id,
    label,
    multiline = false,
    rows = 3,
    placeholder,
    describedBy,
    disabled,
    translate,
    translating = false,
    className,
    inputRef,
    onKeyDown,
    enterKeyHint,
    testId,
}: LocalizedControlProps) {
    const tag =
        translating || binding.untranslated.length === 0 ? null : (
            <TranslationTag missing={binding.untranslated} target={translate} />
        );
    const props = {
        id,
        value: binding.draft,
        disabled,
        dir: binding.dir,
        lang: binding.locale,
        "aria-label": label,
        "aria-invalid": binding.error ? true : undefined,
        "aria-describedby": describedBy,
        placeholder: (binding.missing && !translating ? binding.shown : null) ?? placeholder ?? undefined,
        autoComplete: "off",
        onFocus: binding.onFocus,
        onBlur: binding.onBlur,
        onKeyDown,
        "data-testid": testId,
        "data-locale": binding.locale,
        className: fieldClasses({
            invalid: binding.error !== null,
            className: cn(multiline ? "min-h-24 py-2 leading-6" : "h-10", tag && (multiline ? "pb-7" : "pe-14"), className),
        }),
    } as const;
    return (
        <div className="relative">
            {multiline ? (
                <textarea
                    {...props}
                    ref={inputRef}
                    rows={rows}
                    enterKeyHint={enterKeyHint ?? "enter"}
                    onChange={(event) => binding.setDraft(event.target.value)}
                />
            ) : (
                <input
                    {...props}
                    ref={inputRef}
                    type="text"
                    enterKeyHint={enterKeyHint ?? "done"}
                    onChange={(event) => binding.setDraft(event.target.value)}
                />
            )}
            {tag ? (
                <span className={cn("absolute end-2", multiline ? "bottom-2" : "top-1/2 -translate-y-1/2")}>{tag}</span>
            ) : null}
        </div>
    );
}

/** The line under a localized control: its problem, else what shoppers see when this language is empty. */
export function LocalizedNote({
    binding,
    id,
    hint,
    as: Tag = "p",
    translating = false,
}: {
    binding: LocalizedTextBinding;
    id?: string;
    hint?: string | null;
    /** `span`: inside a help line that is already a paragraph (`FieldShell`); the error is shown by the shell then. */
    as?: "p" | "span";
    /** The translations view: say nothing about the missing language (the row is that translation). */
    translating?: boolean;
}) {
    const t = useTranslations("composer.editor.i18n");
    if (binding.error && Tag === "p") {
        return (
            <p id={id} role="alert" className="text-caption text-danger-ink">
                {binding.error}
            </p>
        );
    }
    if (binding.missing && !translating) {
        const language = t(`languages.${binding.locale}`);
        return (
            <Tag id={id} className="flex items-start gap-1 text-caption text-muted-foreground" data-testid="localized-missing">
                <Languages aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                <span>{binding.shown ? t("missingShows", { language, text: binding.shown }) : t("missing", { language })}</span>
            </Tag>
        );
    }
    if (hint) {
        return (
            <Tag id={id} className="text-caption text-muted-foreground">
                {hint}
            </Tag>
        );
    }
    return null;
}

export interface LocalizedInputProps extends Omit<LocalizedControlProps, "binding" | "describedBy"> {
    value: LocalizedValue | null | undefined;
    onChange: (next: LocalizedValue | null) => void;
    rule: LocalizedRule;
    /** Edit this language instead of the content language. */
    locale?: TextLocale;
    /** A help line shown when there is nothing else to say. */
    hint?: string | null;
    /** Leave out the line under the control (a row that says it elsewhere). */
    hideNote?: boolean;
    /** Required to tie the note to the control; defaults to the control's id. */
    noteId?: string;
}

/** A localized input with its note line. */
export function LocalizedInput({
    value,
    onChange,
    rule,
    locale,
    hint,
    hideNote = false,
    noteId,
    ...control
}: LocalizedInputProps) {
    const binding = useLocalizedText({ value, onChange, rule, locale });
    const messageId = noteId ?? (control.id ? `${control.id}-message` : undefined);
    return (
        <div className="flex flex-col gap-1">
            <LocalizedControl {...control} binding={binding} describedBy={messageId} multiline={rule.multiline} />
            {hideNote ? null : <LocalizedNote binding={binding} id={messageId} hint={hint} translating={control.translating} />}
        </div>
    );
}
