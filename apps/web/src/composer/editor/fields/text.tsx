"use client";

import { checkPlainText, type LocalizedText, TEXT_LIMITS, type TextareaField, type TextField, pageView } from "@calibra/composer";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useLabel } from "../a11y/labels";
import type { FieldControlProps } from "../registries";
import { useEditor } from "../state/context";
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
 * after a short pause. An empty optional text shows what the shop shows instead (the field's
 * placeholder, else the section's own name, which is the template's title) with a "default" badge,
 * so the field never looks blank next to a titled section.
 */
export function TextControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<LocalizedText | null>) {
    const definition = field as TextField | TextareaField;
    const t = useTranslations("composer.editor");
    const id = fieldId(sectionId, field);
    const multiline = definition.kind === "textarea";
    const long = definition.kind === "textarea" && definition.long === true;
    const max = Math.min(
        definition.maxLength,
        multiline ? (long ? TEXT_LIMITS.paragraph : TEXT_LIMITS.textarea) : TEXT_LIMITS.text,
    );
    const maxNewlines = long ? 8 : 4;
    const [locale, setLocale] = useState<Locale>("fa");
    const [draft, setDraft] = useState<Record<Locale, string>>({ fa: value?.fa ?? "", en: value?.en ?? "" });
    const focused = useRef(false);
    const label = useLabel();
    const sectionLabel = useEditor((s) => {
        if (!sectionId) return null;
        for (const list of Object.values(pageView(s.doc, s.page)?.zones ?? {})) {
            const found = list.find((candidate) => candidate.id === sectionId);
            if (found) return s.manifest.sections[found.type]?.label ?? null;
        }
        return null;
    });
    const fallbackKey =
        (definition.kind === "text" ? definition.placeholder : undefined) ??
        (definition.kind === "text" && definition.inline ? sectionLabel : null);
    const fallback = fallbackKey && locale === "fa" ? label(fallbackKey) : null;

    /** Adopt outside changes (undo, typing on the canvas) unless the merchant is typing here. */
    useEffect(() => {
        if (!focused.current) setDraft({ fa: value?.fa ?? "", en: value?.en ?? "" });
    }, [value]);

    const current = draft[locale];
    const checked = checkPlainText(current, { maxLength: max, multiline, maxNewlines });
    const requiredMissing = definition.required === true && locale === "fa" && current.trim() === "";
    let error: string | null = null;
    if (!checked.ok) error = t(`issues.${checked.code}`, { max: checked.params?.max ?? max, min: 0 });
    else if (requiredMissing) error = t("issues.text_required");

    const update = (next: string) => {
        const nextDraft = { ...draft, [locale]: next };
        setDraft(nextDraft);
        const valid = (["fa", "en"] as const).every(
            (key) => checkPlainText(nextDraft[key], { maxLength: max, multiline, maxNewlines }).ok,
        );
        if (!valid || (definition.required && nextDraft.fa.trim() === "")) return;
        onChange(toLocalized(nextDraft));
    };

    const count = [...current].length;
    const showsDefault = fallback !== null && current.trim() === "" && !definition.required;
    const props = {
        id,
        value: current,
        disabled,
        dir: locale === "en" ? "ltr" : "rtl",
        lang: locale,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": `${id}-message`,
        placeholder: fallback ?? undefined,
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
                    <span>
                        {showsDefault ? (
                            <span className="me-1.5 rounded-pill bg-muted px-1.5 py-0.5 text-caption font-medium text-muted-foreground">
                                {t("fields.defaultBadge")}
                            </span>
                        ) : null}
                        {showsDefault ? t("fields.defaultHint") : null}
                        {!showsDefault && definition.kind === "text" && definition.inline ? t("fields.inlineTip") : null}
                    </span>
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
                <textarea {...props} rows={long ? 7 : 3} enterKeyHint="enter" onChange={(event) => update(event.target.value)} />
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
