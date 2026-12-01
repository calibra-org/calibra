"use client";

import type { LocalizedRich, RichTextField } from "@calibra/composer";
import { Check, PenLine } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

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
    const key = sectionId ? `${sectionId}:${field.key}` : null;
    /** Whether this text is being written in place right now (the frame reports it). */
    const [writing, setWriting] = useState(false);
    useEffect(() => store.frame.on("rich-editing", (message) => setWriting(key !== null && message.key === key)), [store, key]);

    return (
        <FieldShell id={id} field={field} as="heading" hint={writing ? t("writing") : t("help")}>
            <div
                className="flex flex-col gap-3 rounded-tile border border-divider bg-surface p-3"
                aria-labelledby={`${id}-label`}
                data-testid="composer-rich-field"
            >
                <p
                    className={cn("text-body-sm text-muted-foreground tabular-nums", nearCap && "text-warning-ink")}
                    aria-live="polite"
                >
                    {counts.chars === 0
                        ? t("empty")
                        : t("stats", { words: counts.words, chars: counts.chars, max: definition.maxChars })}
                </p>
                {writing ? (
                    <button
                        type="button"
                        onClick={() => store.frame.send({ kind: "rich-stop" })}
                        className={buttonClasses({ variant: "primary", size: "sm", className: "self-start" })}
                        data-testid="composer-rich-done"
                    >
                        <Check aria-hidden="true" className="size-4" />
                        {t("doneWriting")}
                    </button>
                ) : (
                    <button
                        type="button"
                        disabled={disabled || !key}
                        onClick={() => key && store.frame.send({ kind: "rich-focus", key })}
                        className={buttonClasses({ variant: "outline", size: "sm", className: "self-start" })}
                        data-testid="composer-rich-edit-on-page"
                    >
                        <PenLine aria-hidden="true" className="size-4" />
                        {t("editOnPage")}
                    </button>
                )}
            </div>
        </FieldShell>
    );
}
