"use client";

import { checkPlainText, type FaqItem, type FaqItemsField, FAQ_ITEMS_MAX, newSectionId, TEXT_LIMITS } from "@calibra/composer";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { FieldControlProps } from "../registries";
import { buttonClasses, cn, Collapsible, fieldClasses, FOCUS_RING, Toggle, ToggleGroup } from "../ui";

import { SortableList } from "./footer/sortable";
import { FieldShell, fieldId } from "./kit";

/**
 * Questions and answers (`faq_items`, docs/pages.md §7.4): a drag-and-drop list of collapsible rows
 * (the footer fields' `SortableList`), each a one-line question and a multi-line answer, Persian
 * first with English behind the row's fa / en switch. Drafts stay local while a text breaks the
 * package's plain-text rule and are committed as soon as every item is valid; an empty question or
 * answer is allowed while writing (the shop skips an item without both).
 *
 * This is the documented fallback for the one-language-at-a-time list rows of the editor's
 * localized-field abstraction: the stored value is identical, so when that lands only each row's
 * body changes.
 */
type Locale = "fa" | "en";

const ANSWER_NEWLINES = (field: FaqItemsField) => Math.min(field.maxAnswerNewlines, TEXT_LIMITS.faqAnswerNewlines);

function questionOk(text: string): boolean {
    return checkPlainText(text, { maxLength: TEXT_LIMITS.faqQuestion }).ok;
}

function answerOk(text: string, field: FaqItemsField): boolean {
    return checkPlainText(text, { maxLength: TEXT_LIMITS.faqAnswer, multiline: true, maxNewlines: ANSWER_NEWLINES(field) }).ok;
}

/** The value to store, or `null` while some text is invalid (English dropped when empty). */
export function committableFaq(items: readonly FaqItem[], field: FaqItemsField): FaqItem[] | null {
    const out: FaqItem[] = [];
    for (const item of items) {
        const texts = [item.q.fa, item.q.en ?? ""];
        const answers = [item.a.fa, item.a.en ?? ""];
        if (!texts.every(questionOk) || !answers.every((text) => answerOk(text, field))) return null;
        const q = item.q.en?.trim() ? { fa: item.q.fa.trim(), en: item.q.en.trim() } : { fa: item.q.fa.trim() };
        const a = item.a.en?.trim() ? { fa: item.a.fa.trim(), en: item.a.en.trim() } : { fa: item.a.fa.trim() };
        out.push({ id: item.id, q, a });
    }
    return out;
}

function toDraft(value: unknown): FaqItem[] {
    return Array.isArray(value) ? (value as FaqItem[]).map((item) => ({ ...item, q: { ...item.q }, a: { ...item.a } })) : [];
}

export function FaqItemsControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<FaqItem[] | null>) {
    const definition = field as FaqItemsField;
    const t = useTranslations("composer.editor.fields.faq");
    const editor = useTranslations("composer.editor");
    const id = fieldId(sectionId, field);
    const [items, setItems] = useState<FaqItem[]>(() => toDraft(value));
    const [open, setOpen] = useState<string | null>(null);
    const [locale, setLocale] = useState<Locale>("fa");
    const editing = useRef(false);
    /** While a text here has focus, outside value changes do not overwrite what is being typed. */
    const typing = {
        onFocus: () => {
            editing.current = true;
        },
        onBlur: () => {
            editing.current = false;
        },
    };
    const max = Math.min(definition.max, FAQ_ITEMS_MAX);

    /** Adopt outside changes (undo, a reload) unless the merchant is typing here. */
    useEffect(() => {
        if (!editing.current) setItems(toDraft(value));
    }, [value]);

    const commit = (next: FaqItem[]) => {
        setItems(next);
        const stored = committableFaq(next, definition);
        if (stored) onChange(stored);
    };

    const setText = (itemId: string, part: "q" | "a", text: string) =>
        commit(items.map((item) => (item.id === itemId ? { ...item, [part]: { ...item[part], [locale]: text } } : item)));

    const add = () => {
        const item: FaqItem = { id: newSectionId("q_"), q: { fa: "" }, a: { fa: "" } };
        commit([...items, item]);
        setOpen(item.id);
    };

    const label = (item: FaqItem, index: number) =>
        (locale === "en" ? item.q.en : item.q.fa)?.trim() || item.q.fa.trim() || t("untitled", { number: index + 1 });

    return (
        <FieldShell
            id={id}
            field={field}
            as="heading"
            hint={t("count", { count: items.length, max })}
            end={
                <ToggleGroup
                    value={locale}
                    onValueChange={(next) => next && setLocale(next)}
                    label={editor("topbar.contentLocale")}
                    className="rounded-control bg-muted p-0.5"
                >
                    <Toggle value="fa" label={editor("fields.fa")} className="h-6 min-w-9">
                        {editor("topbar.fa")}
                    </Toggle>
                    <Toggle value="en" label={editor("fields.enOptional")} className="h-6 min-w-9">
                        EN
                    </Toggle>
                </ToggleGroup>
            }
        >
            <fieldset aria-labelledby={`${id}-label`} className="flex min-w-0 flex-col gap-2">
                <SortableList
                    id={`${id}-list`}
                    items={items}
                    keyOf={(item) => item.id}
                    labelOf={(item) => t("move", { question: label(item, items.indexOf(item)) })}
                    onMove={commit}
                    disabled={disabled}
                    className="flex flex-col gap-2"
                >
                    {(item, index, row) => {
                        const q = (locale === "en" ? item.q.en : item.q.fa) ?? "";
                        const a = (locale === "en" ? item.a.en : item.a.fa) ?? "";
                        const qBad = !questionOk(q);
                        const aBad = !answerOk(a, definition);
                        return (
                            <div
                                ref={row.rowProps.ref}
                                style={row.rowProps.style}
                                className={cn(
                                    "flex items-stretch gap-1 rounded-tile border border-divider bg-surface p-1",
                                    row.dragging && "z-10 shadow-float",
                                )}
                                data-testid="composer-faq-item"
                            >
                                {row.handle}
                                <Collapsible
                                    open={open === item.id}
                                    onOpenChange={(next) => setOpen(next ? item.id : null)}
                                    className="min-w-0 flex-1"
                                    label={
                                        <span className={cn("block truncate text-body-sm", !q.trim() && "text-muted-foreground")}>
                                            {label(item, index)}
                                        </span>
                                    }
                                >
                                    <div className="flex flex-col gap-2 pb-2">
                                        <input
                                            type="text"
                                            value={q}
                                            dir={locale === "en" ? "ltr" : "rtl"}
                                            lang={locale}
                                            disabled={disabled}
                                            autoComplete="off"
                                            enterKeyHint="next"
                                            aria-label={t("question")}
                                            aria-invalid={qBad || undefined}
                                            placeholder={t("question")}
                                            maxLength={TEXT_LIMITS.faqQuestion}
                                            onChange={(event) => setText(item.id, "q", event.target.value)}
                                            {...typing}
                                            className={fieldClasses({ invalid: qBad, className: "h-11" })}
                                        />
                                        <textarea
                                            value={a}
                                            dir={locale === "en" ? "ltr" : "rtl"}
                                            lang={locale}
                                            disabled={disabled}
                                            rows={4}
                                            enterKeyHint="enter"
                                            aria-label={t("answer")}
                                            aria-invalid={aBad || undefined}
                                            placeholder={t("answer")}
                                            maxLength={TEXT_LIMITS.faqAnswer}
                                            onChange={(event) => setText(item.id, "a", event.target.value)}
                                            {...typing}
                                            className={fieldClasses({ invalid: aBad, className: "min-h-24 py-2 leading-6" })}
                                        />
                                        {qBad || aBad ? (
                                            <p role="alert" className="text-caption text-danger-ink">
                                                {t("invalid")}
                                            </p>
                                        ) : null}
                                    </div>
                                </Collapsible>
                                <button
                                    type="button"
                                    aria-label={t("remove", { question: label(item, index) })}
                                    title={t("remove", { question: label(item, index) })}
                                    disabled={disabled}
                                    onClick={() => commit(items.filter((other) => other.id !== item.id))}
                                    className={cn(
                                        "grid size-9 shrink-0 place-items-center self-start rounded-control text-muted-foreground hover:bg-danger-soft hover:text-danger-ink",
                                        FOCUS_RING,
                                    )}
                                >
                                    <Trash2 aria-hidden="true" className="size-4" />
                                </button>
                            </div>
                        );
                    }}
                </SortableList>
                <button
                    type="button"
                    disabled={disabled || items.length >= max}
                    onClick={add}
                    className={buttonClasses({ variant: "outline", size: "sm", className: "self-start" })}
                    data-testid="composer-faq-add"
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("add")}
                </button>
            </fieldset>
        </FieldShell>
    );
}
