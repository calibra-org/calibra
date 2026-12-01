"use client";

import { type LocalizedRich, newSectionId, type RichTextField, type TextLocale } from "@calibra/composer";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useContentLocale } from "../i18n/context";
import type { FieldControlProps } from "../registries";
import { buttonClasses, cn, fieldClasses, FOCUS_RING, Select } from "../ui";

import { SortableList } from "./footer/sortable";
import { FieldShell, fieldId } from "./kit";
import { BLOCK_TYPES, type BlockRow, type BlockType, rowsDoc, rowsLength, toRows } from "./rich-blocks";

/**
 * Formatted text (`rich_text`, docs/pages.md §4.4) as a list of blocks: each row is a heading, a
 * paragraph, a quote or a list (one item per line) with its type picker, reordered by drag and drop.
 * Written in the editor's content language (the top bar's فا / EN switch; each language is its own
 * document). Every change
 * is checked with the package's rich-text rules and committed once valid; bold, italic and links that
 * came with a paragraph (a preset's) are kept until its text is edited.
 *
 * This is the block-list editor the spec names as the fallback while the WYSIWYG editor's dependency
 * (tiptap) awaits approval; the stored value is the same `RichDoc` either way.
 */
const rowKey = () => newSectionId("b_");

function rowsOf(value: LocalizedRich | null | undefined, locale: TextLocale): BlockRow[] {
    return toRows(value?.[locale], () => rowKey());
}

export function RichTextControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<LocalizedRich | null>) {
    const definition = field as RichTextField;
    const t = useTranslations("composer.editor.fields.rich");
    const editor = useTranslations("composer.editor");
    const id = fieldId(sectionId, field);
    const { locale } = useContentLocale();
    const [rows, setRows] = useState<BlockRow[]>(() => rowsOf(value, locale));
    const [error, setError] = useState<string | null>(null);
    const [shownLocale, setShownLocale] = useState(locale);
    /** A language switch drops the other language's draft error. */
    if (shownLocale !== locale) {
        setShownLocale(locale);
        setError(null);
    }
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

    /** Adopt outside changes (undo, a reload) unless the merchant is typing here; a language switch always. */
    const lastLocale = useRef(locale);
    useEffect(() => {
        const switched = lastLocale.current !== locale;
        lastLocale.current = locale;
        if (switched || !editing.current) setRows(rowsOf(value, locale));
    }, [value, locale]);

    const commit = (next: BlockRow[]) => {
        setRows(next);
        const result = rowsDoc(next, definition);
        if (!result.ok) {
            const code = result.issue.code;
            setError(
                editor.has(`issues.${code}`)
                    ? editor(`issues.${code}`, { max: definition.maxChars, min: 0 })
                    : editor("issues.generic"),
            );
            return;
        }
        setError(null);
        const others = { ...value };
        delete others[locale];
        const stored: LocalizedRich = result.doc ? { ...others, [locale]: result.doc } : others;
        onChange(Object.keys(stored).length > 0 ? stored : null);
    };

    const update = (key: string, patch: Partial<BlockRow>) =>
        commit(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

    const add = (t: BlockType) => commit([...rows, { key: rowKey(), t, text: "", source: null }]);

    const typeOptions = BLOCK_TYPES.map((type) => ({ value: type, label: t(`types.${type}`) }));
    const count = rowsLength(rows);

    return (
        <FieldShell
            id={id}
            field={field}
            as="heading"
            error={error}
            hint={
                <span className="flex justify-between gap-2">
                    <span>{t("help")}</span>
                    <span className={cn("tabular-nums", count > definition.maxChars * 0.9 && "text-warning-ink")}>
                        {editor("fields.chars", { count, max: definition.maxChars })}
                    </span>
                </span>
            }
        >
            <fieldset aria-labelledby={`${id}-label`} className="flex min-w-0 flex-col gap-2">
                {rows.length === 0 ? <p className="text-body-sm text-muted-foreground">{t("empty")}</p> : null}
                <SortableList
                    id={`${id}-blocks`}
                    items={rows}
                    keyOf={(row) => row.key}
                    labelOf={(row) => t("move", { type: t(`types.${row.t}`) })}
                    onMove={commit}
                    disabled={disabled}
                    className="flex flex-col gap-2"
                >
                    {(row, _index, sortable) => {
                        const heading = row.t === "h2" || row.t === "h3";
                        const list = row.t === "ul" || row.t === "ol";
                        return (
                            <div
                                ref={sortable.rowProps.ref}
                                style={sortable.rowProps.style}
                                className={cn(
                                    "flex items-stretch gap-1 rounded-tile border border-divider bg-surface p-1",
                                    sortable.dragging && "z-10 shadow-float",
                                )}
                                data-testid="composer-rich-block"
                            >
                                {sortable.handle}
                                <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-1">
                                    <Select
                                        value={row.t}
                                        onValueChange={(next) => next && update(row.key, { t: next as BlockType })}
                                        options={typeOptions}
                                        disabled={disabled}
                                        className="h-9 w-40"
                                    />
                                    <textarea
                                        value={row.text}
                                        dir={locale === "en" ? "ltr" : "rtl"}
                                        lang={locale}
                                        disabled={disabled}
                                        rows={heading ? 1 : list ? 4 : 3}
                                        enterKeyHint="enter"
                                        aria-label={t(`types.${row.t}`)}
                                        placeholder={list ? t("listPlaceholder") : t(`types.${row.t}`)}
                                        onChange={(event) => update(row.key, { text: event.target.value })}
                                        {...typing}
                                        className={fieldClasses({
                                            className: cn("py-2 leading-7", heading ? "min-h-11 font-bold" : "min-h-20"),
                                        })}
                                    />
                                </div>
                                <button
                                    type="button"
                                    aria-label={t("remove")}
                                    title={t("remove")}
                                    disabled={disabled}
                                    onClick={() => commit(rows.filter((other) => other.key !== row.key))}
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
                <div className="flex flex-wrap gap-1.5">
                    {(["h2", "p", "ul"] as const).map((type) => (
                        <button
                            key={type}
                            type="button"
                            disabled={disabled}
                            onClick={() => add(type)}
                            className={buttonClasses({ variant: "outline", size: "sm" })}
                            data-testid={`composer-rich-add-${type}`}
                        >
                            <Plus aria-hidden="true" className="size-4" />
                            {t(`add.${type}`)}
                        </button>
                    ))}
                </div>
            </fieldset>
        </FieldShell>
    );
}
