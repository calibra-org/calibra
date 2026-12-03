"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { CountTabs } from "#/components/CountTabs";
import { EmptyState, type EmptyIllustrationName } from "#/components/empty-state";
import { IconButton } from "#/components/ui/button";
import { HEAD_ROW_CLASS } from "#/components/ui/data-grid/sticky-columns";
import { Input } from "#/components/ui/input";
import { Pencil, Search, Trash2, X } from "#/icons";
import { cn } from "#/lib/utils";

/**
 * The shared pieces of the taxonomy workbench lists (brands, attributes, attribute terms; tags is the
 * reference these were lifted from). Each list keeps its own table columns and copy; these parts keep
 * the chrome identical: count tabs + search in one header band, 44px rows with `bg-selected`, row
 * actions on hover, a plain footer count and the one-line empty state (spec §4.6, §6.2, §6.6).
 */

/** Header row of a workbench table: the admin's table header band (40px, inset, strong rule). */
export const workbenchHeadRowClass = HEAD_ROW_CLASS;

/** A workbench body row: 44px, hairline separators, hover tint, `bg-selected` when active or checked; checkboxes and buttons centre on the row (no baseline drop). */
export function workbenchRowClass(highlighted: boolean): string {
    return cn(
        "group/row h-11 cursor-pointer border-border-subtle border-b transition-colors duration-150 last:border-b-0 hover:duration-0 [&>td>*]:align-middle",
        highlighted ? "bg-selected" : "hover:bg-accent",
    );
}

/** Clicks on these never open the row: they are controls of their own. */
const ROW_CONTROL = 'a, button, input, select, textarea, label, [role="switch"], [role="checkbox"], [role="menuitem"]';

/**
 * A `<tbody>` click handler that opens the clicked row in the inspector (`docs/detail-pages.md`
 * §1.1: a row opens its record wherever it is clicked, not only on its name). Each row carries
 * `data-row-id`; clicks on a control inside it (checkbox, actions, drag grip) are left alone.
 */
export function workbenchRowOpen(onOpen: (id: number) => void) {
    return (event: { target: EventTarget | null }) => {
        if (!(event.target instanceof Element) || event.target.closest(ROW_CONTROL) !== null) return;
        const row = event.target.closest("tr[data-row-id]");
        const id = row === null ? Number.NaN : Number(row.getAttribute("data-row-id"));
        if (Number.isFinite(id)) onOpen(id);
    };
}

/** The row's primary-column name button: foreground 500 with a hover underline, never violet (spec §4.6). */
export const workbenchNameButtonClass =
    "block max-w-full truncate rounded-sm text-start font-medium text-foreground outline-none underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring";

interface WorkbenchListHeaderProps<K extends string> {
    tabs?: readonly { key: K; label: string; count: number }[];
    filter?: K;
    onFilterChange?: (next: K) => void;
    filtersLabel?: string;
    locale: Locale;
    search: string;
    onSearchChange: (value: string) => void;
    searchPlaceholder: string;
    clearSearchLabel: string;
    /** Extra controls at the inline end of the search row (expand / collapse all, …). */
    trailing?: ReactNode;
}

/** The list card's header band: optional count tabs over a `sm` search field (spec §6.2). */
export function WorkbenchListHeader<K extends string>({
    tabs,
    filter,
    onFilterChange,
    filtersLabel,
    locale,
    search,
    onSearchChange,
    searchPlaceholder,
    clearSearchLabel,
    trailing,
}: WorkbenchListHeaderProps<K>) {
    const hasTabs = tabs !== undefined && filter !== undefined && onFilterChange !== undefined;
    return (
        <div className={cn("flex flex-col gap-2 border-border border-b px-3 pb-2", hasTabs ? "pt-1" : "pt-2")}>
            {hasTabs && (
                <CountTabs tabs={tabs} value={filter} onChange={onFilterChange} locale={locale} aria-label={filtersLabel} />
            )}
            <div className="flex items-center justify-between gap-2">
                <WorkbenchSearchField
                    search={search}
                    onSearchChange={onSearchChange}
                    placeholder={searchPlaceholder}
                    clearLabel={clearSearchLabel}
                />
                {trailing}
            </div>
        </div>
    );
}

interface WorkbenchSearchFieldProps {
    search: string;
    onSearchChange: (value: string) => void;
    placeholder: string;
    clearLabel: string;
}

/** A 28px search input with a leading glyph and a ghost clear button. */
export function WorkbenchSearchField({ search, onSearchChange, placeholder, clearLabel }: WorkbenchSearchFieldProps) {
    return (
        <div className="relative w-full sm:w-60">
            <Search
                className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
            />
            <Input
                value={search}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                className="h-7 ps-8 pe-8"
            />
            {search.length > 0 && (
                <IconButton
                    type="button"
                    size="xs"
                    tooltip={false}
                    aria-label={clearLabel}
                    onClick={() => onSearchChange("")}
                    className="absolute end-0.5 top-1/2 -translate-y-1/2"
                >
                    <X aria-hidden="true" />
                </IconButton>
            )}
        </div>
    );
}

interface WorkbenchRowActionsProps {
    editLabel: string;
    deleteLabel: string;
    onEdit: () => void;
    onDelete: () => void;
    /** Keep the actions visible (the row is the inspector's target). */
    pinned?: boolean;
    /** Extra ghost actions before edit (e.g. the attribute's "terms" link). */
    children?: ReactNode;
}

/** Ghost `icon-xs` row actions, hidden until the row is hovered or focused; touch always shows them (spec §4.6). */
export function WorkbenchRowActions({
    editLabel,
    deleteLabel,
    onEdit,
    onDelete,
    pinned = false,
    children,
}: WorkbenchRowActionsProps) {
    return (
        <div
            className={cn(
                "inline-flex items-center gap-0.5 opacity-0 transition-opacity duration-150 pointer-coarse:opacity-100",
                "group-focus-within/row:opacity-100 group-hover/row:opacity-100",
                pinned && "opacity-100",
            )}
        >
            {children}
            <IconButton type="button" size="xs" aria-label={editLabel} onClick={onEdit}>
                <Pencil aria-hidden="true" />
            </IconButton>
            <IconButton type="button" size="xs" tone="danger" aria-label={deleteLabel} onClick={onDelete}>
                <Trash2 aria-hidden="true" />
            </IconButton>
        </div>
    );
}

/** The list card's foot: a plain `text-meta` count under a hairline. Renders nothing for an empty list. */
export function WorkbenchFooterCount({ total, children }: { total: number; children: ReactNode }) {
    if (total === 0) return null;
    return <p className="border-border border-t px-4 py-2 text-meta text-muted-foreground">{children}</p>;
}

interface WorkbenchEmptyListProps {
    illustration: EmptyIllustrationName;
    title: string;
    description: string;
    /** Nothing matched a search or filter rather than nothing exists yet. */
    noResults: boolean;
    /** Drops the search and filter: the no-results state's way out. */
    onClear?: () => void;
}

/**
 * The empty state inside a workbench list card (spec §6.6). First use explains the taxonomy and
 * leaves "Add" to the header and the inspector beside it; no results offers "Clear filters".
 */
export function WorkbenchEmptyList({ illustration, title, description, noResults, onClear }: WorkbenchEmptyListProps) {
    const t = useTranslations("EmptyState");
    return (
        <EmptyState
            size="page"
            intent={noResults ? "no-results" : "first-use"}
            illustration={illustration}
            title={title}
            description={description}
            action={noResults && onClear !== undefined ? { label: t("clearFilters"), onClick: onClear } : undefined}
            className="flex-1"
        />
    );
}

/** Idle inspector: one centred line and a muted icon — no dashed box, no CTA (spec §6.4). */
export function WorkbenchInspectorIdle({
    icon: Icon,
    children,
}: {
    icon: ComponentType<SVGProps<SVGSVGElement>>;
    children: ReactNode;
}) {
    return (
        <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-card px-6 py-10 text-center">
            <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
            <p className="max-w-64 text-muted-foreground text-ui">{children}</p>
        </div>
    );
}
