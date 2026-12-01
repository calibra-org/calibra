"use client";

import {
    type FaqItem,
    type FaqItemsField,
    FAQ_ITEMS_MAX,
    type LocalizedText,
    newSectionId,
    shownText,
    TEXT_LIMITS,
    textIn,
} from "@calibra/composer";
import { CircleHelp, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useContentLocale } from "../i18n/context";
import { LocalizedInput, TranslationTag } from "../i18n/localized-input";
import type { LocalizedRule } from "../i18n/model";
import type { FieldControlProps } from "../registries";
import { useEditorStore } from "../state/context";
import { buttonClasses, cn, FOCUS_RING, useToast } from "../ui";

import { SortableList } from "./footer/sortable";
import { FieldShell, fieldId } from "./kit";
import { ListRow } from "./list/list-row";

/**
 * Questions and answers (`faq_items`, docs/pages.md §7.4): a drag-and-drop list of collapsible rows
 * (the footer fields' `SortableList` with the shared `ListRow`), each a one-line question and a multi-line answer in the
 * editor's content language (the top bar's فا / EN switch), through the editor's localized inputs:
 * a text is judged by the package's plain-text rules as it is typed and only a valid one is stored;
 * the other languages are written in the translations view. An empty question or answer is allowed
 * while writing (the shop skips an item without both).
 */
const QUESTION_RULE: LocalizedRule = { maxLength: TEXT_LIMITS.faqQuestion };

function answerRule(field: FaqItemsField): LocalizedRule {
    return {
        maxLength: TEXT_LIMITS.faqAnswer,
        multiline: true,
        maxNewlines: Math.min(field.maxAnswerNewlines, TEXT_LIMITS.faqAnswerNewlines),
    };
}

const asText = (value: unknown): LocalizedText =>
    value && typeof value === "object" && !Array.isArray(value) ? { fa: "", ...(value as Partial<LocalizedText>) } : { fa: "" };

/** The stored items, each with both texts present (a text cleared in every language is `{ fa: "" }`). */
export function toFaqItems(value: unknown): FaqItem[] {
    if (!Array.isArray(value)) return [];
    return value
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .map((item) => ({ id: String(item.id), q: asText(item.q), a: asText(item.a) }));
}

export function FaqItemsControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<FaqItem[] | null>) {
    const definition = field as FaqItemsField;
    const t = useTranslations("composer.editor.fields.faq");
    const tToast = useTranslations("composer.editor.toast");
    const content = useContentLocale();
    const store = useEditorStore();
    const toast = useToast();
    const id = fieldId(sectionId, field);
    const [items, setItems] = useState<FaqItem[]>(() => toFaqItems(value));
    const [open, setOpen] = useState<string | null>(null);
    const lastSent = useRef<unknown>(value);
    const max = Math.min(definition.max, FAQ_ITEMS_MAX);
    const answerRuleOf = answerRule(definition);

    /** Adopt outside changes (undo, the canvas, the translations view); our own echo is skipped. */
    useEffect(() => {
        if (value !== lastSent.current) setItems(toFaqItems(value));
    }, [value]);

    const commit = (next: FaqItem[]) => {
        setItems(next);
        lastSent.current = next;
        onChange(next);
    };

    const setText = (itemId: string, part: "q" | "a", next: LocalizedText | null) =>
        commit(items.map((item) => (item.id === itemId ? { ...item, [part]: next ?? { fa: "" } } : item)));

    const add = () => {
        const item: FaqItem = { id: newSectionId("q_"), q: { fa: "" }, a: { fa: "" } };
        commit([...items, item]);
        setOpen(item.id);
    };

    const label = (item: FaqItem, index: number) => shownText(item.q, content.locale) || t("untitled", { number: index + 1 });

    return (
        <FieldShell id={id} field={field} as="heading" hint={t("count", { count: items.length, max })}>
            <SortableList
                id={`${id}-list`}
                items={items}
                keyOf={(item) => item.id}
                labelOf={(item) => t("move", { question: label(item, items.indexOf(item)) })}
                onMove={commit}
                disabled={disabled}
                className="gap-0.5"
            >
                {(item, index, sortable) => {
                    const shown = shownText(item.q, content.locale);
                    const answer = shownText(item.a, content.locale);
                    const untranslated = content.locales.filter(
                        (locale) =>
                            locale !== content.locale &&
                            ((textIn(item.q, content.locale) && !textIn(item.q, locale)) ||
                                (textIn(item.a, content.locale) && !textIn(item.a, locale))),
                    );
                    return (
                        <ListRow
                            key={item.id}
                            sortable={sortable}
                            leading={<CircleHelp aria-hidden="true" className="size-4" />}
                            title={<bdi>{label(item, index)}</bdi>}
                            titleMuted={!shown || !textIn(item.q, content.locale)}
                            meta={answer ? <bdi>{answer}</bdi> : null}
                            end={<TranslationTag missing={untranslated} />}
                            open={open === item.id}
                            onOpenChange={(next) => setOpen(next ? item.id : null)}
                            toggleLabel={t("edit", { question: label(item, index) })}
                            testId="composer-faq-item"
                        >
                            <LocalizedInput
                                id={`${id}-${item.id}-q`}
                                value={item.q}
                                onChange={(next) => setText(item.id, "q", next as LocalizedText | null)}
                                rule={QUESTION_RULE}
                                label={t("question")}
                                placeholder={t("question")}
                                disabled={disabled}
                                enterKeyHint="next"
                                translate={sectionId ? { sectionId, textKey: `${field.key}:${index}:q` } : undefined}
                            />
                            <LocalizedInput
                                id={`${id}-${item.id}-a`}
                                value={item.a}
                                onChange={(next) => setText(item.id, "a", next as LocalizedText | null)}
                                rule={answerRuleOf}
                                rows={4}
                                label={t("answer")}
                                placeholder={t("answer")}
                                disabled={disabled}
                                translate={sectionId ? { sectionId, textKey: `${field.key}:${index}:a` } : undefined}
                            />
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                    commit(items.filter((other) => other.id !== item.id));
                                    toast({
                                        title: t("removed"),
                                        action: { label: tToast("undo"), onClick: () => store.undo() },
                                    });
                                }}
                                className={cn(
                                    "flex h-8 items-center gap-1.5 self-start rounded-control px-2 text-body-sm text-danger-ink hover:bg-danger-soft",
                                    FOCUS_RING,
                                )}
                            >
                                <Trash2 aria-hidden="true" className="size-4" />
                                {t("remove", { question: label(item, index) })}
                            </button>
                        </ListRow>
                    );
                }}
            </SortableList>
            {items.length < max && !disabled ? (
                <button
                    type="button"
                    onClick={add}
                    className={cn(buttonClasses({ variant: "outline", size: "sm" }), "gap-1.5 self-start")}
                    data-testid="composer-faq-add"
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("add")}
                </button>
            ) : null}
        </FieldShell>
    );
}
