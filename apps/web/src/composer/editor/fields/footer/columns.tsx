"use client";

import {
    type LinkColumn,
    type LinkColumnsField,
    type LocalizedText,
    type LocalizedValue,
    newSectionId,
    shownText,
    TEXT_LIMITS,
    textIn,
} from "@calibra/composer";
import { type LinkValue, MAX_LINK_LABEL, UNSAFE_IN_LINK } from "@calibra/links";
import { AlertTriangle, EyeOff, Link2, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useContentLocale } from "../../i18n/context";
import { LocalizedInput, TranslationTag } from "../../i18n/localized-input";
import type { LocalizedRule } from "../../i18n/model";
import type { FieldControlProps } from "../../registries";
import { useEditorStore } from "../../state/context";
import { buttonClasses, cn, FOCUS_RING, iconButtonClasses, Menu, Switch, useToast } from "../../ui";
import { FieldShell, fieldId } from "../kit";
import { KindIcon, readablePath } from "../link-picker/describe";
import { LinkField, useLinkSummary } from "../link-picker/link-field";
import { cachedTargetLabel } from "../link-picker/use-link-data";
import { ListRow } from "../list/list-row";

import { type SortableRowProps, SortableList } from "./sortable";

/**
 * The footer's link columns (`link_columns`). Each column is a quiet card: its title (in the
 * editor's content language only), the "top categories, automatically" option, then its links as
 * compact rows (drag handle · kind · the text shoppers see · where it goes). A row opens its own
 * small editor in place (target through the link picker, an optional label, remove); the label
 * defaults to the target's own name, so most links need no typing. Columns and links reorder by
 * drag and drop. Removing a column or a link is one undoable step, offered back in a toast.
 *
 * Drafts stay local while incomplete (a column without a title, a link not picked yet) and are
 * written as soon as the whole value is valid, so a half-made column never reaches the document.
 */
type DraftLink = { id: string; link: LinkValue | null };
type DraftColumn = Omit<LinkColumn, "links" | "title"> & { title: LocalizedText | null; links: DraftLink[] };

const TITLE_RULE: LocalizedRule = { maxLength: TEXT_LIMITS.columnTitle, required: true };
const LABEL_RULE: LocalizedRule = {
    maxLength: MAX_LINK_LABEL,
    shape: "label",
    check: (text) => (UNSAFE_IN_LINK.test(text) || /[<>]/.test(text) ? "text_html" : null),
};

function toDraft(value: unknown): DraftColumn[] {
    return Array.isArray(value) ? (value as LinkColumn[]).map((column) => ({ ...column, links: [...column.links] })) : [];
}

function committable(columns: DraftColumn[]): LinkColumn[] | null {
    const out: LinkColumn[] = [];
    for (const column of columns) {
        if (!column.title || (!textIn(column.title, "fa") && !textIn(column.title, "en"))) return null;
        const links = column.links.filter((item): item is { id: string; link: LinkValue } => item.link !== null);
        out.push({ id: column.id, title: column.title, source: column.source, links });
    }
    return out;
}

/** The link with its label replaced (no label: the target's own name shows). */
function withLabel(link: LinkValue, label: LocalizedValue | null): LinkValue {
    const next = { ...link } as LinkValue;
    if (label) next.label = label;
    else delete next.label;
    return next;
}

export function LinkColumnsControl({ field, value, onChange, sectionId, disabled }: FieldControlProps<LinkColumn[]>) {
    const t = useTranslations("composer.editor.footer");
    const content = useContentLocale();
    const store = useEditorStore();
    const toast = useToast();
    const tToast = useTranslations("composer.editor.toast");
    const definition = field as LinkColumnsField;
    const id = fieldId(sectionId, field);
    const [columns, setColumns] = useState<DraftColumn[]>(() => toDraft(value));
    /** The one link row whose editor is open (`<column id>:<link id>`). */
    const [openLink, setOpenLink] = useState<string | null>(null);
    /** A column just added: its title takes the focus. */
    const [fresh, setFresh] = useState<string | null>(null);
    const lastSent = useRef<unknown>(value);
    useEffect(() => {
        if (value !== lastSent.current) setColumns(toDraft(value));
    }, [value]);

    const commit = (next: DraftColumn[]): boolean => {
        setColumns(next);
        const out = committable(next);
        if (!out) return false;
        lastSent.current = out;
        onChange(out);
        return true;
    };
    const update = (index: number, patch: Partial<DraftColumn>) =>
        commit(columns.map((column, at) => (at === index ? { ...column, ...patch } : column)));
    /** A removal the merchant can take back from the toast (the store's own undo step). */
    const removed = (written: boolean, message: string) => {
        if (written) toast({ title: message, action: { label: tToast("undo"), onClick: () => store.undo() } });
    };

    const nameOf = (column: DraftColumn) => shownText(column.title, content.locale, "label") ?? t("untitled");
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
                className="gap-2.5"
            >
                {(column, index, row) => (
                    <ColumnCard
                        key={column.id}
                        row={row}
                        column={column}
                        index={index}
                        sectionId={sectionId}
                        fieldKey={field.key}
                        maxLinks={definition.maxLinks}
                        disabled={disabled}
                        focusTitle={fresh === column.id}
                        openLink={openLink}
                        onOpenLink={setOpenLink}
                        onTitle={(title) => update(index, { title: title as LocalizedText | null })}
                        onSource={(source) => update(index, { source })}
                        onLinks={(links) => update(index, { links })}
                        onAddLink={() => {
                            const link = { id: newSectionId("fl_"), link: null };
                            setColumns(
                                columns.map((candidate, at) =>
                                    at === index ? { ...candidate, links: [...candidate.links, link] } : candidate,
                                ),
                            );
                            setOpenLink(`${column.id}:${link.id}`);
                        }}
                        onRemoveLink={(linkIndex) => {
                            const item = column.links[linkIndex];
                            const written = update(index, { links: column.links.filter((_, at) => at !== linkIndex) });
                            removed(written && item?.link !== null, t("linkRemoved"));
                        }}
                        onRemove={() => {
                            const written = commit(columns.filter((_, at) => at !== index));
                            removed(written, t("columnRemoved", { name: nameOf(column) }));
                        }}
                    />
                )}
            </SortableList>
            {canAddColumn ? (
                <button
                    type="button"
                    onClick={() => {
                        const column: DraftColumn = { id: newSectionId("fc_"), title: null, source: "links", links: [] };
                        setColumns([...columns, column]);
                        setFresh(column.id);
                    }}
                    className={cn(buttonClasses({ variant: "outline", size: "sm" }), "gap-1.5 self-start")}
                >
                    <Plus aria-hidden="true" className="size-4" />
                    {t("addColumn")}
                </button>
            ) : null}
        </FieldShell>
    );
}

function ColumnCard({
    row,
    column,
    index,
    sectionId,
    fieldKey,
    maxLinks,
    disabled,
    focusTitle,
    openLink,
    onOpenLink,
    onTitle,
    onSource,
    onLinks,
    onAddLink,
    onRemoveLink,
    onRemove,
}: {
    row: SortableRowProps;
    column: DraftColumn;
    index: number;
    sectionId: string | null;
    fieldKey: string;
    maxLinks: number;
    disabled: boolean;
    focusTitle: boolean;
    openLink: string | null;
    onOpenLink: (key: string | null) => void;
    onTitle: (title: LocalizedValue | null) => void;
    onSource: (source: DraftColumn["source"]) => void;
    onLinks: (links: DraftLink[]) => void;
    onAddLink: () => void;
    onRemoveLink: (index: number) => void;
    onRemove: () => void;
}) {
    const t = useTranslations("composer.editor.footer");
    const content = useContentLocale();
    const titleId = `${fieldKey}-${column.id}-title`;
    const name = shownText(column.title, content.locale, "label") ?? t("untitled");
    const automatic = column.source === "top_categories";
    const titleRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
    useEffect(() => {
        if (focusTitle) titleRef.current?.focus();
    }, [focusTitle]);
    return (
        <li
            ref={row.rowProps.ref}
            style={row.rowProps.style}
            data-column={column.id}
            className={cn(
                "flex flex-col gap-1 rounded-tile bg-muted/40 p-1.5 pb-2",
                row.dragging && "relative z-10 bg-surface shadow-float",
            )}
        >
            <div className="flex items-start gap-0.5">
                <div className="flex h-10 shrink-0">{row.handle}</div>
                <div className="min-w-0 flex-1">
                    <LocalizedInput
                        id={titleId}
                        value={column.title}
                        onChange={onTitle}
                        rule={TITLE_RULE}
                        label={t("columnTitle")}
                        placeholder={t("columnTitle")}
                        disabled={disabled}
                        inputRef={titleRef}
                        enterKeyHint="next"
                        translate={sectionId ? { sectionId, textKey: `${fieldKey}:${index}:title` } : undefined}
                        className="border-transparent bg-transparent font-bold hover:border-border focus-visible:bg-field"
                        testId="footer-column-title"
                    />
                </div>
                <Menu
                    align="end"
                    trigger={
                        <button
                            type="button"
                            aria-label={t("columnActions", { name })}
                            disabled={disabled}
                            className={iconButtonClasses({ size: "sm", className: "mt-1 shrink-0" })}
                            data-testid="footer-column-menu"
                        >
                            <MoreHorizontal aria-hidden="true" className="size-4" />
                        </button>
                    }
                    entries={[
                        {
                            label: t("removeColumn"),
                            icon: <Trash2 aria-hidden="true" className="size-4" />,
                            tone: "danger",
                            onSelect: onRemove,
                        },
                    ]}
                />
            </div>
            <div className="flex flex-col gap-1 ps-7">
                <Switch
                    checked={automatic}
                    onCheckedChange={(on) => onSource(on ? "top_categories" : "links")}
                    disabled={disabled}
                    label={<span className="text-body-sm">{t("autoCategories")}</span>}
                    description={<span className="text-caption">{t("autoCategoriesHint")}</span>}
                    className="min-h-0 gap-3 rounded-control px-1 py-1.5"
                />
                {automatic ? null : (
                    <>
                        <SortableList
                            id={`${fieldKey}-${column.id}`}
                            items={column.links}
                            keyOf={(item) => item.id}
                            labelOf={(item) =>
                                t("dragLink", {
                                    name:
                                        item.link?.label?.[content.locale] ??
                                        (item.link ? cachedTargetLabel(item.link) : null) ??
                                        t("untitled"),
                                })
                            }
                            onMove={onLinks}
                            disabled={disabled}
                            className="gap-0.5"
                        >
                            {(item, linkIndex, linkRow) => (
                                <LinkRow
                                    key={item.id}
                                    sortable={linkRow}
                                    item={item}
                                    sectionId={sectionId}
                                    textKey={`${fieldKey}:${index}:${linkIndex}:label`}
                                    disabled={disabled}
                                    open={openLink === `${column.id}:${item.id}`}
                                    onOpenChange={(open) => onOpenLink(open ? `${column.id}:${item.id}` : null)}
                                    onChange={(link) =>
                                        onLinks(
                                            column.links.map((candidate, at) =>
                                                at === linkIndex ? { ...candidate, link } : candidate,
                                            ),
                                        )
                                    }
                                    onRemove={() => onRemoveLink(linkIndex)}
                                />
                            )}
                        </SortableList>
                        {column.links.length < maxLinks && !disabled ? (
                            <button
                                type="button"
                                onClick={onAddLink}
                                className={cn(
                                    "flex h-9 items-center gap-2 self-start rounded-control px-2 text-body-sm font-medium text-accent-ink hover:bg-accent-soft/60",
                                    FOCUS_RING,
                                )}
                                data-testid="footer-add-link"
                            >
                                <Plus aria-hidden="true" className="size-4" />
                                {t("addLink")}
                            </button>
                        ) : (
                            <p className="px-2 text-caption text-muted-foreground">{t("linkMax", { max: maxLinks })}</p>
                        )}
                    </>
                )}
            </div>
        </li>
    );
}

/**
 * One link as a compact row: the text shoppers see (its own label in this language, else the
 * target's name) and, quietly, where it goes. Open, it edits the target, the label and offers remove.
 */
function LinkRow({
    sortable,
    item,
    sectionId,
    textKey,
    disabled,
    open,
    onOpenChange,
    onChange,
    onRemove,
}: {
    sortable: SortableRowProps;
    item: DraftLink;
    sectionId: string | null;
    textKey: string;
    disabled: boolean;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onChange: (link: LinkValue | null) => void;
    onRemove: () => void;
}) {
    const t = useTranslations("composer.editor.footer");
    const tLinks = useTranslations("composer.links");
    const content = useContentLocale();
    const { link, target, missing } = useLinkSummary(item.link);
    const label = link?.label ?? null;
    const own = shownText(label, content.locale, "label");
    const targetName = missing ? tLinks("missing") : (target?.label ?? null);
    const path = readablePath(target?.path ?? null);
    const kindName = link ? tLinks(`kinds.${link.kind}`) : null;
    /** The path is Latin (`/pages/about-us`): isolated left to right so it never flips around the kind in RTL. */
    const where =
        kindName || path ? (
            <>
                {kindName}
                {kindName && path ? " · " : null}
                {path ? <bdi dir="ltr">{path}</bdi> : null}
            </>
        ) : null;
    const title = own ?? targetName ?? t("pickTarget");
    /** A link shoppers do not see: its target is hidden, unpublished or in the trash. */
    const hidden = !missing && target !== null && target.published === false;
    const untranslated = label ? content.locales.filter((locale) => locale !== content.locale && !textIn(label, locale)) : [];
    const linkId = `${textKey.replace(/[^A-Za-z0-9_-]/g, "-")}-target`;
    let leading = <Link2 aria-hidden="true" className="size-4" />;
    if (missing) leading = <AlertTriangle aria-hidden="true" className="size-4 text-danger-ink" />;
    else if (hidden) leading = <EyeOff aria-hidden="true" className="size-4 text-warning-ink" />;
    else if (link) leading = <KindIcon kind={link.kind} className="size-4" />;
    let meta: ReactNode = own && targetName ? <bdi>{targetName}</bdi> : where;
    if (hidden) meta = <span className="text-warning-ink">{tLinks("unpublished")}</span>;

    return (
        <ListRow
            sortable={sortable}
            leading={leading}
            title={<bdi>{title}</bdi>}
            titleMuted={!link}
            meta={meta}
            end={own ? <TranslationTag missing={untranslated} /> : null}
            open={open}
            onOpenChange={onOpenChange}
            toggleLabel={t("editLink", { name: title })}
            testId="footer-link-row"
        >
            {missing || hidden ? (
                <output className="flex flex-col items-start gap-2 rounded-tile bg-warning-soft px-3 py-2 text-body-sm text-warning-ink">
                    <span>{missing ? t("linkGone") : t("linkHidden")}</span>
                    <button
                        type="button"
                        onClick={onRemove}
                        disabled={disabled}
                        className={buttonClasses({ variant: "outline", size: "sm", className: "gap-1.5 bg-surface" })}
                        data-testid="footer-link-remove-warned"
                    >
                        <Trash2 aria-hidden="true" className="size-4" />
                        {t("removeLink")}
                    </button>
                </output>
            ) : null}
            <div className="flex flex-col gap-1.5">
                <label htmlFor={linkId} className="text-caption font-bold text-muted-foreground">
                    {t("linkTarget")}
                </label>
                <LinkField
                    id={linkId}
                    value={item.link}
                    disabled={disabled}
                    invalid={missing}
                    autoOpen={item.link === null}
                    onChange={(next) => onChange(next ? withLabel(next, label) : null)}
                />
            </div>
            {link ? (
                <div className="flex flex-col gap-1.5">
                    <label htmlFor={`${linkId}-label`} className="text-caption font-bold text-muted-foreground">
                        {t("linkLabel")}
                    </label>
                    <LocalizedInput
                        id={`${linkId}-label`}
                        value={label}
                        onChange={(next) => onChange(withLabel(link, next))}
                        rule={LABEL_RULE}
                        placeholder={targetName}
                        hint={t("linkLabelHint")}
                        disabled={disabled}
                        translate={sectionId && label ? { sectionId, textKey } : undefined}
                        testId="footer-link-label"
                    />
                </div>
            ) : null}
            <button
                type="button"
                onClick={onRemove}
                disabled={disabled}
                className={cn(
                    "flex h-8 items-center gap-1.5 self-start rounded-control px-2 text-body-sm text-danger-ink hover:bg-danger-soft",
                    FOCUS_RING,
                )}
                data-testid="footer-link-remove"
            >
                <Trash2 aria-hidden="true" className="size-4" />
                {t("removeLink")}
            </button>
        </ListRow>
    );
}
