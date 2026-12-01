"use client";

import type { LocalizedRich, RichTextField } from "@calibra/composer";
import { PenLine } from "lucide-react";
import { useTranslations } from "next-intl";

import { ownDoc, richCounts } from "../frame-agent/rich/model";
import { useContentLocale } from "../i18n/context";
import type { FieldControlProps } from "../registries";
import { useEditorStore } from "../state/context";
import { buttonClasses, cn } from "../ui";

import { FieldShell, fieldId } from "./kit";

/**
 * Formatted text (`rich_text`, docs/pages.md §4.4) is written in place on the canvas (the frame's
 * writer: headings, lists, quotes, dividers, bold, italic and shop links, exactly as shoppers will
 * see it). The settings panel only points there: how to write, how long the current language's
 * text is against its cap, and a button that starts writing on the page.
 */
export function RichTextControl({ field, value, sectionId, disabled }: FieldControlProps<LocalizedRich | null>) {
    const definition = field as RichTextField;
    const t = useTranslations("composer.editor.fields.rich");
    const store = useEditorStore();
    const id = fieldId(sectionId, field);
    const { locale } = useContentLocale();
    const counts = richCounts(ownDoc(value, locale));
    const nearCap = counts.chars > definition.maxChars * 0.9;

    return (
        <FieldShell id={id} field={field} as="heading" hint={t("help")}>
            <div
                className="flex flex-col gap-3 rounded-tile border border-divider bg-surface p-3"
                aria-labelledby={`${id}-label`}
                data-testid="composer-rich-field"
            >
                <p className={cn("text-body-sm text-muted-foreground tabular-nums", nearCap && "text-warning-ink")}>
                    {counts.chars === 0
                        ? t("empty")
                        : t("stats", { words: counts.words, chars: counts.chars, max: definition.maxChars })}
                </p>
                <button
                    type="button"
                    disabled={disabled || !sectionId}
                    onClick={() => sectionId && store.frame.send({ kind: "rich-focus", key: `${sectionId}:${field.key}` })}
                    className={buttonClasses({ variant: "outline", size: "sm", className: "self-start" })}
                    data-testid="composer-rich-edit-on-page"
                >
                    <PenLine aria-hidden="true" className="size-4" />
                    {t("editOnPage")}
                </button>
            </div>
        </FieldShell>
    );
}
