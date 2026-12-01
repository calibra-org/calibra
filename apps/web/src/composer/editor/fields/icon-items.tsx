"use client";

import { ICON_ITEM_LIMITS, type IconItem, type IconItemsField, type LocalizedText, shownText, textIn } from "@calibra/composer";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { SectionIcon } from "../gallery/section-icon";
import { useContentLocale } from "../i18n/context";
import { LocalizedInput, TranslationTag } from "../i18n/localized-input";
import type { LocalizedRule } from "../i18n/model";
import type { FieldControlProps } from "../registries";
import { useEditorStore } from "../state/context";
import { buttonClasses, cn, FOCUS_RING, Toggle, ToggleGroup, useToast } from "../ui";

import { SortableList } from "./footer/sortable";
import { FieldShell, fieldId } from "./kit";
import { ListRow } from "./list/list-row";

/**
 * A short list of promises ("fast delivery", "original goods"): each an icon from the template's
 * curated set, a title and an optional line, in the editor's content language. Shown as compact
 * rows (icon · title · line) that open their own editor in place; reordered by drag and drop
 * (pointer, touch, keyboard). Items keep a client-only key so a row keeps its focus and its open
 * state while the list is reordered.
 */
type Row = { key: string; item: IconItem };

let counter = 0;
const nextKey = () => `item-${(counter += 1)}`;

const TITLE_RULE: LocalizedRule = { maxLength: ICON_ITEM_LIMITS.title, required: true };
const BODY_RULE: LocalizedRule = { maxLength: ICON_ITEM_LIMITS.body };

const hasTitle = (item: IconItem) => textIn(item.title, "fa") !== "" || textIn(item.title, "en") !== "";

export function IconItemsControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<IconItem[]>) {
    const t = useTranslations("composer.editor.fields");
    const tToast = useTranslations("composer.editor.toast");
    const content = useContentLocale();
    const store = useEditorStore();
    const toast = useToast();
    const definition = field as IconItemsField;
    const id = fieldId(sectionId, field);
    const items = Array.isArray(value) ? value : [];
    const [rows, setRows] = useState<Row[]>(() => items.map((item) => ({ key: nextKey(), item })));
    const [open, setOpen] = useState<string | null>(null);
    const lastSent = useRef(items);
    useEffect(() => {
        if (value !== lastSent.current) setRows((Array.isArray(value) ? value : []).map((item) => ({ key: nextKey(), item })));
    }, [value]);

    const commit = (next: Row[]): boolean => {
        setRows(next);
        if (!next.every((row) => hasTitle(row.item))) return false;
        const out = next.map((row) => row.item);
        lastSent.current = out;
        onChange(out);
        return true;
    };
    const change = (index: number, item: IconItem) =>
        commit(rows.map((candidate, at) => (at === index ? { ...candidate, item } : candidate)));

    const canAdd = rows.length < definition.max && !disabled;
    return (
        <FieldShell id={id} field={field} as="heading" hint={t("iconItemMax", { max: definition.max })}>
            <SortableList
                id={id}
                items={rows}
                keyOf={(row) => row.key}
                labelOf={(row) => t("iconItemMove", { name: shownText(row.item.title, content.locale) ?? t("iconItemTitle") })}
                onMove={commit}
                disabled={disabled}
                className="gap-0.5"
            >
                {(row, index, sortable) => {
                    const title = shownText(row.item.title, content.locale);
                    const body = shownText(row.item.body ?? null, content.locale);
                    const untranslated = content.locales.filter(
                        (locale) =>
                            locale !== content.locale &&
                            ((textIn(row.item.title, content.locale) && !textIn(row.item.title, locale)) ||
                                (textIn(row.item.body ?? null, content.locale) && !textIn(row.item.body ?? null, locale))),
                    );
                    return (
                        <ListRow
                            key={row.key}
                            sortable={sortable}
                            leading={<SectionIcon name={row.item.icon} className="size-4" />}
                            title={<bdi>{title ?? t("iconItemTitle")}</bdi>}
                            titleMuted={!title || !textIn(row.item.title, content.locale)}
                            meta={body ? <bdi>{body}</bdi> : null}
                            end={<TranslationTag missing={untranslated} />}
                            open={open === row.key}
                            onOpenChange={(next) => setOpen(next ? row.key : null)}
                            toggleLabel={t("iconItemEdit", { name: title ?? t("iconItemTitle") })}
                            testId="icon-item-row"
                        >
                            <ToggleGroup
                                value={row.item.icon}
                                onValueChange={(icon) => icon && change(index, { ...row.item, icon })}
                                label={t("iconItemIcon")}
                                disabled={disabled}
                                className="flex-wrap"
                            >
                                {definition.icons.map((icon) => (
                                    <Toggle key={icon} value={icon} label={icon} className="size-8 min-w-8 px-0">
                                        <SectionIcon name={icon} className="size-4" />
                                    </Toggle>
                                ))}
                            </ToggleGroup>
                            <LocalizedInput
                                id={`${id}-${row.key}-title`}
                                value={row.item.title}
                                onChange={(next) =>
                                    change(index, { ...row.item, title: (next as LocalizedText | null) ?? { fa: "" } })
                                }
                                rule={TITLE_RULE}
                                label={t("iconItemTitle")}
                                placeholder={t("iconItemTitle")}
                                disabled={disabled}
                                enterKeyHint="next"
                                translate={sectionId ? { sectionId, textKey: `${field.key}:${index}:title` } : undefined}
                            />
                            <LocalizedInput
                                id={`${id}-${row.key}-body`}
                                value={row.item.body ?? null}
                                onChange={(next) => change(index, { ...row.item, body: (next as LocalizedText | null) ?? null })}
                                rule={BODY_RULE}
                                label={t("iconItemBody")}
                                placeholder={t("iconItemBody")}
                                disabled={disabled}
                                translate={sectionId ? { sectionId, textKey: `${field.key}:${index}:body` } : undefined}
                            />
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                    const written = commit(rows.filter((_, at) => at !== index));
                                    if (written)
                                        toast({
                                            title: t("iconItemRemoved"),
                                            action: { label: tToast("undo"), onClick: () => store.undo() },
                                        });
                                }}
                                className={cn(
                                    "flex h-8 items-center gap-1.5 self-start rounded-control px-2 text-body-sm text-danger-ink hover:bg-danger-soft",
                                    FOCUS_RING,
                                )}
                            >
                                <Trash2 aria-hidden="true" className="size-4" />
                                {t("iconItemRemove")}
                            </button>
                        </ListRow>
                    );
                }}
            </SortableList>
            {canAdd ? (
                <button
                    type="button"
                    onClick={() => {
                        const row = { key: nextKey(), item: { icon: definition.icons[0] ?? "", title: { fa: "" }, body: null } };
                        setRows([...rows, row]);
                        setOpen(row.key);
                    }}
                    className={cn(buttonClasses({ variant: "outline", size: "sm" }), "gap-1.5 self-start")}
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("iconItemAdd")}
                </button>
            ) : null}
        </FieldShell>
    );
}
