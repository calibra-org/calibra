"use client";

import {
    checkPlainText,
    type LinkColumn,
    type LinkColumnsField,
    type LocalizedText,
    newSectionId,
    TEXT_LIMITS,
} from "@calibra/composer";
import type { LinkValue } from "@calibra/links";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { FieldControlProps } from "../../registries";
import { buttonClasses, cn, Collapsible, fieldClasses, FOCUS_RING, Switch } from "../../ui";
import { FieldShell, fieldId } from "../kit";
import { LinkField } from "../link-picker/link-field";

import { SortableList } from "./sortable";

/**
 * The footer's link columns (`link_columns`): add, rename and remove columns, add, pick, label and
 * remove links, and reorder both by drag and drop. A column can instead follow the shop's main
 * categories automatically. Every link is a structured link from the link picker (a category, a
 * product, a page, another site…), resolved to its current URL when the shop renders.
 *
 * Drafts stay local while incomplete (an empty title, a link not picked yet) and are committed as
 * soon as the whole value is valid, so a half-typed column never reaches the document.
 */
type DraftLink = { id: string; link: LinkValue | null };
type DraftColumn = Omit<LinkColumn, "links"> & { links: DraftLink[] };

const titleOk = (text: string, required: boolean) =>
    (!required || text.trim() !== "") && checkPlainText(text, { maxLength: TEXT_LIMITS.columnTitle }).ok;

const LABEL_MAX = 60;

function toDraft(value: unknown): DraftColumn[] {
    return Array.isArray(value) ? (value as LinkColumn[]).map((column) => ({ ...column, links: [...column.links] })) : [];
}

function committable(columns: DraftColumn[]): LinkColumn[] | null {
    const out: LinkColumn[] = [];
    for (const column of columns) {
        if (!titleOk(column.title.fa, true) || !titleOk(column.title.en ?? "", false)) return null;
        const links = column.links.filter((item): item is { id: string; link: LinkValue } => item.link !== null);
        const title: LocalizedText = column.title.en?.trim()
            ? { fa: column.title.fa.trim(), en: column.title.en.trim() }
            : { fa: column.title.fa.trim() };
        out.push({ id: column.id, title, source: column.source, links });
    }
    return out;
}

/** A link's own label in one locale, written back onto the structured link. */
function withLabel(link: LinkValue, locale: "fa" | "en", text: string): LinkValue {
    const label = { ...link.label, [locale]: text };
    if (!label.fa) delete label.fa;
    if (!label.en) delete label.en;
    const next = { ...link } as LinkValue;
    if (label.fa || label.en) next.label = label;
    else delete next.label;
    return next;
}

function LinkRow({
    item,
    onChange,
    onRemove,
    disabled,
    handle,
}: {
    item: DraftLink;
    onChange: (link: LinkValue | null) => void;
    onRemove: () => void;
    disabled: boolean;
    handle: ReactNode;
}) {
    const t = useTranslations("composer.editor.footer");
    const label = item.link?.label;
    return (
        <div className="flex gap-1.5">
            {handle}
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <LinkField
                    id={`fl-${item.id}`}
                    value={item.link}
                    disabled={disabled}
                    invalid={item.link === null}
                    onChange={(link) => onChange(link ? (label ? { ...link, label } : link) : null)}
                />
                {item.link ? (
                    <div className="grid grid-cols-2 gap-1.5">
                        <input
                            type="text"
                            dir="rtl"
                            lang="fa"
                            value={label?.fa ?? ""}
                            maxLength={LABEL_MAX}
                            disabled={disabled}
                            aria-label={t("linkLabel")}
                            placeholder={t("linkLabel")}
                            title={t("linkLabelHint")}
                            enterKeyHint="next"
                            onChange={(event) => onChange(withLabel(item.link!, "fa", event.target.value))}
                            className={fieldClasses({ className: "h-9 min-w-0" })}
                        />
                        <input
                            type="text"
                            dir="ltr"
                            lang="en"
                            value={label?.en ?? ""}
                            maxLength={LABEL_MAX}
                            disabled={disabled}
                            aria-label={`${t("linkLabel")} (EN)`}
                            placeholder="EN"
                            enterKeyHint="done"
                            onChange={(event) => onChange(withLabel(item.link!, "en", event.target.value))}
                            className={fieldClasses({ className: "h-9 min-w-0" })}
                        />
                    </div>
                ) : null}
            </div>
            <button
                type="button"
                aria-label={t("removeLink")}
                title={t("removeLink")}
                disabled={disabled}
                onClick={onRemove}
                className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-danger-soft hover:text-danger-ink",
                    FOCUS_RING,
                )}
            >
                <Trash2 aria-hidden="true" className="size-4" />
            </button>
        </div>
    );
}

export function LinkColumnsControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<LinkColumn[]>) {
    const t = useTranslations("composer.editor.footer");
    const definition = field as LinkColumnsField;
    const id = fieldId(sectionId, field);
    const [columns, setColumns] = useState<DraftColumn[]>(() => toDraft(value));
    const lastSent = useRef<unknown>(value);
    useEffect(() => {
        if (value !== lastSent.current) setColumns(toDraft(value));
    }, [value]);

    const commit = (next: DraftColumn[]) => {
        setColumns(next);
        const out = committable(next);
        if (!out) return;
        lastSent.current = out;
        onChange(out);
    };
    const update = (index: number, patch: Partial<DraftColumn>) =>
        commit(columns.map((column, at) => (at === index ? { ...column, ...patch } : column)));

    const nameOf = (column: DraftColumn) => column.title.fa || column.title.en || t("untitled");
    const canAddColumn = !disabled && columns.length < definition.maxColumns;

    return (
        <FieldShell id={id} field={field} as="heading" hint={t("columnMax", { max: definition.maxColumns })}>
            <SortableList
                id={id}
                items={columns}
                keyOf={(column) => column.id}
                labelOf={(column) => t("dragColumn", { name: nameOf(column) })}
                onMove={commit}
                disabled={disabled}
            >
                {(column, index, row) => {
                    const faOk = titleOk(column.title.fa, true);
                    return (
                        <li
                            ref={row.rowProps.ref}
                            style={row.rowProps.style}
                            data-column={column.id}
                            className={cn(
                                "flex flex-col gap-2 rounded-tile border border-border bg-surface p-2",
                                row.dragging && "z-10 shadow-float ring-1 ring-accent",
                            )}
                        >
                            <div className="flex gap-1.5">
                                {row.handle}
                                <div className="grid min-w-0 flex-1 grid-cols-[3fr_2fr] gap-1.5">
                                    <input
                                        type="text"
                                        dir="rtl"
                                        lang="fa"
                                        value={column.title.fa}
                                        maxLength={TEXT_LIMITS.columnTitle}
                                        disabled={disabled}
                                        aria-label={t("columnTitle")}
                                        aria-invalid={!faOk || undefined}
                                        placeholder={t("columnTitle")}
                                        enterKeyHint="next"
                                        onChange={(event) =>
                                            update(index, { title: { ...column.title, fa: event.target.value } })
                                        }
                                        className={fieldClasses({ invalid: !faOk, className: "h-9 min-w-0 font-bold" })}
                                    />
                                    <input
                                        type="text"
                                        dir="ltr"
                                        lang="en"
                                        value={column.title.en ?? ""}
                                        maxLength={TEXT_LIMITS.columnTitle}
                                        disabled={disabled}
                                        aria-label={t("columnTitleEn")}
                                        placeholder={t("columnTitleEn")}
                                        enterKeyHint="done"
                                        onChange={(event) =>
                                            update(index, { title: { ...column.title, en: event.target.value } })
                                        }
                                        className={fieldClasses({ className: "h-9 min-w-0" })}
                                    />
                                </div>
                                <button
                                    type="button"
                                    aria-label={t("removeColumn")}
                                    title={t("removeColumn")}
                                    disabled={disabled}
                                    onClick={() => commit(columns.filter((_, at) => at !== index))}
                                    className={cn(
                                        "grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground hover:bg-danger-soft hover:text-danger-ink",
                                        FOCUS_RING,
                                    )}
                                >
                                    <Trash2 aria-hidden="true" className="size-4" />
                                </button>
                            </div>
                            <Switch
                                checked={column.source === "top_categories"}
                                onCheckedChange={(on) => update(index, { source: on ? "top_categories" : "links" })}
                                disabled={disabled}
                                label={t("autoCategories")}
                                description={column.source === "top_categories" ? t("autoCategoriesHint") : undefined}
                                className="px-1"
                            />
                            {column.source === "links" ? (
                                <Collapsible
                                    label={t("links", { count: column.links.length })}
                                    defaultOpen={column.links.length === 0}
                                    className="px-1"
                                >
                                    <div className="flex flex-col gap-2 border-s-2 border-divider ps-2">
                                        <SortableList
                                            id={`${id}-${column.id}`}
                                            items={column.links}
                                            keyOf={(item) => item.id}
                                            labelOf={(item) =>
                                                t("dragLink", { name: item.link?.label?.fa ?? item.link?.kind ?? t("untitled") })
                                            }
                                            onMove={(links) => update(index, { links })}
                                            disabled={disabled}
                                        >
                                            {(item, linkIndex, linkRow) => (
                                                <li
                                                    ref={linkRow.rowProps.ref}
                                                    style={linkRow.rowProps.style}
                                                    className={cn(
                                                        "rounded-control bg-background p-1",
                                                        linkRow.dragging && "z-10 shadow-float ring-1 ring-accent",
                                                    )}
                                                >
                                                    <LinkRow
                                                        item={item}
                                                        disabled={disabled}
                                                        handle={linkRow.handle}
                                                        onChange={(link) =>
                                                            update(index, {
                                                                links: column.links.map((candidate, at) =>
                                                                    at === linkIndex ? { ...candidate, link } : candidate,
                                                                ),
                                                            })
                                                        }
                                                        onRemove={() =>
                                                            update(index, {
                                                                links: column.links.filter((_, at) => at !== linkIndex),
                                                            })
                                                        }
                                                    />
                                                </li>
                                            )}
                                        </SortableList>
                                        {column.links.length < definition.maxLinks && !disabled ? (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setColumns(
                                                        columns.map((candidate, at) =>
                                                            at === index
                                                                ? {
                                                                      ...candidate,
                                                                      links: [
                                                                          ...candidate.links,
                                                                          { id: newSectionId("fl_"), link: null },
                                                                      ],
                                                                  }
                                                                : candidate,
                                                        ),
                                                    )
                                                }
                                                className={cn(
                                                    buttonClasses({ variant: "ghost", size: "sm" }),
                                                    "gap-1.5 self-start",
                                                )}
                                            >
                                                <Plus aria-hidden="true" className="size-4" />
                                                {t("addLink")}
                                            </button>
                                        ) : (
                                            <p className="text-caption text-muted-foreground">
                                                {t("linkMax", { max: definition.maxLinks })}
                                            </p>
                                        )}
                                    </div>
                                </Collapsible>
                            ) : null}
                        </li>
                    );
                }}
            </SortableList>
            {canAddColumn ? (
                <button
                    type="button"
                    onClick={() =>
                        setColumns([...columns, { id: newSectionId("fc_"), title: { fa: "" }, source: "links", links: [] }])
                    }
                    className={cn(buttonClasses({ variant: "outline", size: "sm" }), "gap-1.5 self-start")}
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("addColumn")}
                </button>
            ) : null}
        </FieldShell>
    );
}
