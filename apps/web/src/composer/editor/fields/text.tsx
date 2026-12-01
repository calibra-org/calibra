"use client";

import { type LocalizedText, pageView, TEXT_LIMITS, type TextareaField, type TextField } from "@calibra/composer";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { useLabel } from "../a11y/labels";
import { LocalizedControl, LocalizedNote } from "../i18n/localized-input";
import type { LocalizedRule } from "../i18n/model";
import { useLocalizedText } from "../i18n/use-localized-text";
import type { FieldControlProps } from "../registries";
import { useEditor } from "../state/context";
import { cn } from "../ui";

import { FieldShell, fieldId } from "./kit";

/**
 * A localized text setting (`text`: one line, `textarea`: a few lines), edited in the editor's
 * content language only (the top bar's فا / EN switch; the canvas shows the same language). The
 * other languages live in the translations view; a quiet tag at the input's end says when one is
 * still missing. Checked as the merchant types with the package's plain-text rule (the server
 * applies the same one): an invalid draft is shown with the reason and never sent. Typing
 * coalesces into one undo step and saves after a short pause. An empty optional text shows what
 * the shop shows instead (the other language's text, else the field's placeholder or the section's
 * own name) with a "default" badge, so the field never looks blank next to a titled section.
 */
export function TextControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<LocalizedText | null>) {
    const definition = field as TextField | TextareaField;
    const t = useTranslations("composer.editor");
    const uiLocale = useLocale();
    const id = fieldId(sectionId, field);
    const multiline = definition.kind === "textarea";
    const long = definition.kind === "textarea" && definition.long === true;
    let cap: number = TEXT_LIMITS.text;
    if (multiline) cap = long ? TEXT_LIMITS.paragraph : TEXT_LIMITS.textarea;
    const max = Math.min(definition.maxLength, cap);
    const rule = useMemo<LocalizedRule>(
        () => ({ maxLength: max, multiline, maxNewlines: long ? 8 : 4, required: definition.required === true }),
        [max, multiline, long, definition.required],
    );
    const binding = useLocalizedText({ value, onChange: (next) => onChange(next as LocalizedText | null), rule });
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
    /** The page heading's title falls back to the page's own title, in the language being edited. */
    const pageTitle = useEditor((s) =>
        definition.kind === "text" && definition.fallbackPageTitle && s.pageTarget
            ? ((s.pageTarget.meta.title[binding.locale]?.trim() || s.pageTarget.meta.title.fa) ?? null)
            : null,
    );
    /** The template's own copy is in the interface's language: offered only when that is the language being edited. */
    const fallback = pageTitle || (fallbackKey && binding.locale === uiLocale ? label(fallbackKey) : null);

    const count = [...binding.draft].length;
    const showsDefault = fallback !== null && binding.draft.trim() === "" && !binding.missing && !definition.required;
    let hint: string | null = null;
    if (showsDefault) hint = t("fields.defaultHint");
    else if (definition.kind === "text" && definition.inline) hint = t("fields.inlineTip");

    return (
        <FieldShell
            id={id}
            field={field}
            error={binding.error}
            hint={
                <span className="flex justify-between gap-2">
                    <span className="min-w-0">
                        {binding.missing ? (
                            <LocalizedNote binding={binding} as="span" />
                        ) : (
                            <>
                                {showsDefault ? (
                                    <span className="me-1.5 rounded-pill bg-muted px-1.5 py-0.5 text-caption font-medium text-muted-foreground">
                                        {t("fields.defaultBadge")}
                                    </span>
                                ) : null}
                                {hint}
                            </>
                        )}
                    </span>
                    <span className={cn("shrink-0 tabular-nums", count > max * 0.9 && "text-warning-ink")}>
                        {t("fields.chars", { count, max })}
                    </span>
                </span>
            }
        >
            <LocalizedControl
                binding={binding}
                id={id}
                multiline={multiline}
                rows={long ? 7 : 3}
                placeholder={fallback}
                describedBy={`${id}-message`}
                disabled={disabled}
                translate={sectionId ? { sectionId, textKey: field.key } : undefined}
                className={multiline ? undefined : "h-11"}
            />
        </FieldShell>
    );
}
