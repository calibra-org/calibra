"use client";

import { checkPlainText, type LocalizedText, TEXT_LIMITS, type TextareaField, type TextField } from "@calibra/composer";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { FieldControlProps } from "../registries";
import { cn, fieldClasses, Toggle, ToggleGroup } from "../ui";

import { FieldShell, fieldId } from "./kit";

type Locale = "fa" | "en";

/** The canonical value of the two drafts (`en` dropped when empty, `null` when both are). */
export function toLocalized(draft: Record<Locale, string>): LocalizedText | null {
    const fa = draft.fa.trim();
    const en = draft.en.trim();
    if (!fa && !en) return null;
    return en ? { fa, en } : { fa };
}

/**
 * A localized text (`text`: one line, `textarea`: a few lines). Persian first, English optional
 * behind a small fa / en switch; the field's own direction follows the language. Checked as the
 * merchant types with the package's plain-text rule (the server applies the same one): an invalid
 * draft is shown with the reason and never sent. Typing coalesces into one undo step and saves
 * after a short pause.
 */
export function TextControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<LocalizedText | null>) {
    const definition = field as TextField | TextareaField;
    const t = useTranslations("composer.editor");
    const id = fieldId(sectionId, field);
    const multiline = definition.kind === "textarea";
    const max = Math.min(definition.maxLength, multiline ? TEXT_LIMITS.textarea : TEXT_LIMITS.text);
    const [locale, setLocale] = useState<Locale>("fa");
    const [draft, setDraft] = useState<Record<Locale, string>>({ fa: value?.fa ?? "", en: value?.en ?? "" });
    const focused = useRef(false);

    /** Adopt outside changes (undo, typing on the canvas) unless the merchant is typing here. */
    useEffect(() => {
        if (!focused.current) setDraft({ fa: value?.fa ?? "", en: value?.en ?? "" });
    }, [value]);

    const current = draft[locale];
    const checked = checkPlainText(current, { maxLength: max, multiline, maxNewlines: 4 });
    const requiredMissing = definition.required === true && locale === "fa" && current.trim() === "";
    let error: string | null = null;
    if (!checked.ok) error = t(`issues.${checked.code}`, { max: checked.params?.max ?? max, min: 0 });
    else if (requiredMissing) error = t("issues.text_required");

    const update = (next: string) => {
        const nextDraft = { ...draft, [locale]: next };
        setDraft(nextDraft);
        const valid = (["fa", "en"] as const).every(
            (key) => checkPlainText(nextDraft[key], { maxLength: max, multiline, maxNewlines: 4 }).ok,
        );
        if (!valid || (definition.required && nextDraft.fa.trim() === "")) return;
        onChange(toLocalized(nextDraft));
    };

    const count = [...current].length;
    const props = {
        id,
        value: current,
        disabled,
        dir: locale === "en" ? "ltr" : "rtl",
        lang: locale,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": `${id}-message`,
        onFocus: () => {
            focused.current = true;
        },
        onBlur: () => {
            focused.current = false;
        },
        className: fieldClasses({ invalid: error !== null, className: cn(multiline ? "min-h-24 py-2 leading-6" : "h-11") }),
    } as const;

    return (
        <FieldShell
            id={id}
            field={field}
            error={error}
            hint={
                <span className="flex justify-between gap-2">
                    <span>{definition.kind === "text" && definition.inline ? t("fields.inlineTip") : null}</span>
                    <span className={cn("tabular-nums", count > max * 0.9 && "text-warning-ink")}>
                        {t("fields.chars", { count, max })}
                    </span>
                </span>
            }
            end={
                <ToggleGroup
                    value={locale}
                    onValueChange={(next) => next && setLocale(next)}
                    label={t("topbar.contentLocale")}
                    className="rounded-control bg-muted p-0.5"
                >
                    <Toggle value="fa" label={t("fields.fa")} className="h-6 min-w-9">
                        {t("topbar.fa")}
                    </Toggle>
                    <Toggle value="en" label={t("fields.enOptional")} className="h-6 min-w-9">
                        EN
                    </Toggle>
                </ToggleGroup>
            }
        >
            {multiline ? (
                <textarea {...props} rows={3} enterKeyHint="enter" onChange={(event) => update(event.target.value)} />
            ) : (
                <input
                    {...props}
                    type="text"
                    autoComplete="off"
                    enterKeyHint="done"
                    onChange={(event) => update(event.target.value)}
                />
            )}
        </FieldShell>
    );
}
