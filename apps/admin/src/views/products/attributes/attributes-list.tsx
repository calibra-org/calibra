"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { Fragment, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { BulkSelectionBar } from "#/components/ui/bulk-selection-bar";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { DataGridCellCode } from "#/components/ui/data-grid/cells";
import { Skeleton } from "#/components/ui/skeleton";
import { TableHead } from "#/components/ui/table";
import { ChevronDown, ChevronRight, Settings2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useAttributeTerms } from "#/lib/queries/attributes";
import { routes } from "#/lib/routes";
import type { AdminAttribute } from "#/lib/types";
import { cn } from "#/lib/utils";

import { SortHeader } from "../_shared/sort-header";
import { workbenchListClass, workbenchScrollClass } from "../_shared/workbench-layout";
import { useWorkbenchLoading, WorkbenchLoadingColumns, WorkbenchLoadingRows } from "../_shared/workbench-loading";
import { SlugChip } from "../_taxonomy-shared/slug-chip";
import {
    WorkbenchEmptyList,
    WorkbenchFooterCount,
    WorkbenchListHeader,
    WorkbenchRowActions,
    workbenchNameButtonClass,
    workbenchRowClass,
    workbenchRowOpen,
} from "../_taxonomy-shared/workbench-list-parts";

import type { AttributeSortKey } from "./attributes-view";

/** The real row's cells, for the loading rows. */
const ROW_CELLS = [
    "w-10 ps-4 pe-2",
    "max-w-0 px-3",
    "hidden max-w-0 px-3 sm:table-cell",
    "hidden px-3 sm:table-cell",
    "whitespace-nowrap px-3",
    "w-px whitespace-nowrap ps-2 pe-4 text-end",
];

interface AttributesListProps {
    /** The first load: the header over loading rows, as many as the list held last time. */
    isLoading: boolean;
    rows: AdminAttribute[];
    visibleRows: AdminAttribute[];
    selectedId: number | null;
    selectedIds: Set<number>;
    search: string;
    sortKey: AttributeSortKey;
    sortDir: "asc" | "desc";
    locale: Locale;
    onSearchChange: (value: string) => void;
    onSort: (key: AttributeSortKey) => void;
    onSelectRow: (id: number) => void;
    onToggleSelected: (id: number) => void;
    onToggleAllSelected: () => void;
    onClearSelected: () => void;
    onBulkDelete: () => void;
    onEdit: (id: number) => void;
    onDelete: (id: number) => void;
}

/**
 * Attributes list. Flat list with sortable columns (name / slug) and three row-hover actions:
 * Configure terms (primary — navigates to the per-attribute terms page), Edit, Delete.
 * Bulk-select via the leading checkbox column. Each row carries an expand toggle that lazily
 * loads that attribute's terms on demand ({@link useAttributeTerms}) — the index render itself
 * never fans out a terms request, which is the whole point of the de-RSC refactor.
 */
export function AttributesList({
    isLoading,
    rows,
    visibleRows,
    selectedId,
    selectedIds,
    search,
    sortKey,
    sortDir,
    locale,
    onSearchChange,
    onSort,
    onSelectRow,
    onToggleSelected,
    onToggleAllSelected,
    onClearSelected,
    onBulkDelete,
    onEdit,
    onDelete,
}: AttributesListProps) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("Attributes");
    const tToolbar = useTranslations("Attributes.toolbar");
    const tTable = useTranslations("Attributes.table");
    const tOrderBy = useTranslations("Attributes.orderBy");
    const tBulk = useTranslations("Attributes.bulk");
    const [expandedId, setExpandedId] = useState<number | null>(null);
    const { headRef, rows: loadingRows, widths } = useWorkbenchLoading(isLoading, search.length > 0, rows.length);
    const shownRows = isLoading ? loadingRows : visibleRows.length;
    const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((row) => selectedIds.has(row.id));

    return (
        <div className={cn(workbenchListClass, "gap-0 p-0")}>
            <WorkbenchListHeader
                locale={locale}
                search={search}
                onSearchChange={onSearchChange}
                searchPlaceholder={tToolbar("searchPlaceholder")}
                clearSearchLabel={tToolbar("clearSearch")}
            />

            <BulkSelectionBar
                count={selectedIds.size}
                locale={locale}
                labels={{
                    selected: tBulk("selected", { count: selectedIds.size }),
                    cancel: tBulk("clear"),
                    delete: tBulk("delete"),
                }}
                onCancel={onClearSelected}
                onDelete={onBulkDelete}
            />

            {(isLoading ? loadingRows : visibleRows.length) === 0 ? (
                <div className={cn("contents", isLoading && "invisible")}>
                    <EmptyList
                        hasSearch={search.length > 0}
                        totalAttributes={rows.length}
                        onClear={() => {
                            onSearchChange("");
                        }}
                    />
                </div>
            ) : (
                <div className={workbenchScrollClass}>
                    <table className={cn("w-full text-ui", widths !== undefined && "table-fixed")}>
                        <WorkbenchLoadingColumns widths={widths} />
                        <thead>
                            <tr ref={headRef}>
                                <TableHead className="w-10 ps-4 pe-2">
                                    <Checkbox
                                        aria-label={tToolbar("selectAll")}
                                        checked={allVisibleSelected}
                                        onCheckedChange={onToggleAllSelected}
                                    />
                                </TableHead>
                                <SortHeader
                                    label={tTable("name")}
                                    active={sortKey === "name"}
                                    direction={sortDir}
                                    onClick={() => onSort("name")}
                                />
                                <SortHeader
                                    label={tTable("code")}
                                    active={sortKey === "slug"}
                                    direction={sortDir}
                                    onClick={() => onSort("slug")}
                                    className="hidden sm:table-cell"
                                />
                                <TableHead className="hidden sm:table-cell">{tTable("orderBy")}</TableHead>
                                <TableHead className="whitespace-nowrap">{tTable("termsPreview")}</TableHead>
                                <TableHead className="w-px whitespace-nowrap pe-4">
                                    <span className="sr-only">{tTable("actions")}</span>
                                </TableHead>
                            </tr>
                        </thead>
                        {isLoading ? (
                            <WorkbenchLoadingRows count={loadingRows} cells={ROW_CELLS} />
                        ) : (
                            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- delegated row click; each row keeps its focusable name button for keyboard users
                            <tbody onClick={workbenchRowOpen(onSelectRow)}>
                                {visibleRows.map((row) => {
                                    const isSelected = selectedIds.has(row.id);
                                    const isActive = selectedId === row.id;
                                    const isExpanded = expandedId === row.id;
                                    const rowName = row.name[mainLocale] || tTable("untitled");
                                    return (
                                        <Fragment key={row.id}>
                                            <tr
                                                data-row-id={row.id}
                                                aria-selected={isActive || undefined}
                                                className={cn(
                                                    workbenchRowClass(isActive || isSelected),
                                                    isExpanded && "border-b-0",
                                                )}
                                            >
                                                <td className="w-10 ps-4 pe-2">
                                                    <Checkbox
                                                        aria-label={tToolbar("selectRow", { name: rowName })}
                                                        checked={isSelected}
                                                        onCheckedChange={() => onToggleSelected(row.id)}
                                                    />
                                                </td>
                                                <td className="max-w-0 px-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => onSelectRow(row.id)}
                                                        title={rowName}
                                                        className={workbenchNameButtonClass}
                                                    >
                                                        {rowName}
                                                    </button>
                                                </td>
                                                <td className="hidden max-w-0 px-3 sm:table-cell">
                                                    {/**
                                                     * A Latin code (what the form slugifies to) is a muted code chip; an imported code
                                                     * with Persian letters stays plain LTR text, since a monospace font breaks Persian joins.
                                                     */}
                                                    {isLatinCode(row.code) ? (
                                                        <DataGridCellCode value={row.code} />
                                                    ) : (
                                                        <SlugChip value={row.code} />
                                                    )}
                                                </td>
                                                <td className="hidden px-3 sm:table-cell">
                                                    <span className="text-muted-foreground text-meta">
                                                        {tOrderBy(row.orderBy)}
                                                    </span>
                                                </td>
                                                <td className="whitespace-nowrap px-3">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setExpandedId((current) => (current === row.id ? null : row.id))
                                                        }
                                                        aria-expanded={isExpanded}
                                                        className="inline-flex items-center gap-1 rounded-sm text-muted-foreground text-ui outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
                                                    >
                                                        {isExpanded ? (
                                                            <ChevronDown
                                                                className="size-3.5 text-muted-foreground"
                                                                aria-hidden="true"
                                                            />
                                                        ) : (
                                                            <ChevronRight
                                                                className="size-3.5 text-muted-foreground"
                                                                data-rtl-flip
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                        {tTable("termsPreview")}
                                                    </button>
                                                </td>
                                                <td className="w-px whitespace-nowrap ps-2 pe-4 text-end">
                                                    <WorkbenchRowActions
                                                        pinned={isActive}
                                                        editLabel={tTable("editAria", { name: rowName })}
                                                        deleteLabel={tTable("deleteAria", { name: rowName })}
                                                        onEdit={() => onEdit(row.id)}
                                                        onDelete={() => onDelete(row.id)}
                                                    >
                                                        <IconButton
                                                            size="xs"
                                                            aria-label={tTable("termsAria", { name: rowName })}
                                                            // oxlint-disable-next-line typescript/no-explicit-any -- Link href is locale-aware
                                                            render={
                                                                <Link
                                                                    href={
                                                                        routes.products.attribute.generate({ id: row.id }) as any
                                                                    }
                                                                />
                                                            }
                                                        >
                                                            <Settings2 aria-hidden="true" />
                                                        </IconButton>
                                                    </WorkbenchRowActions>
                                                </td>
                                            </tr>
                                            {isExpanded && (
                                                <tr className="border-border-subtle border-b bg-inset last:border-b-0">
                                                    <td colSpan={6} className="px-4 py-2">
                                                        <TermsRow attributeId={row.id} attributeName={rowName} locale={locale} />
                                                    </td>
                                                </tr>
                                            )}
                                        </Fragment>
                                    );
                                })}
                            </tbody>
                        )}
                    </table>
                </div>
            )}

            <WorkbenchFooterCount total={isLoading ? loadingRows : rows.length}>
                {shownRows === (isLoading ? loadingRows : rows.length)
                    ? t("footerCount.total", { total: formatNumber(isLoading ? loadingRows : rows.length, locale) })
                    : t("footerCount.partial", {
                          visible: formatNumber(shownRows, locale),
                          total: formatNumber(isLoading ? loadingRows : rows.length, locale),
                      })}
            </WorkbenchFooterCount>
        </div>
    );
}

/** Printable ASCII only: safe for the monospace code chip. */
function isLatinCode(code: string): boolean {
    return /^[\x20-\x7E]+$/.test(code);
}

interface TermsRowProps {
    attributeId: number;
    attributeName: string;
    locale: Locale;
}

/**
 * Lazily-loaded terms strip for an expanded attribute row. The terms query fires only when this
 * component mounts (i.e. when the operator expands the row), so the index render never fans out
 * one terms request per attribute — replacing the old SSR N+1.
 */
function TermsRow({ attributeId, attributeName, locale }: TermsRowProps) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("Attributes.table");
    const { data, isPending, refetch } = useAttributeTerms({ attributeId });

    if (isPending) {
        return (
            <div className="flex flex-wrap items-center gap-1.5">
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-5 w-12 rounded-full" />
            </div>
        );
    }

    if (data === undefined) {
        return (
            <button type="button" onClick={() => void refetch()} className="text-danger text-meta hover:underline">
                {t("termsLoadError")}
            </button>
        );
    }

    const terms = data;
    if (terms.length === 0) {
        return (
            // oxlint-disable-next-line typescript/no-explicit-any -- Link href is locale-aware
            <Link
                href={routes.products.attribute.generate({ id: attributeId }) as any}
                className="text-link text-meta hover:underline"
            >
                {t("termsConfigureFor", { name: attributeName })}
            </Link>
        );
    }

    return (
        <div className="flex flex-wrap items-center gap-1 text-meta">
            <span className="me-1 font-medium text-foreground tabular-nums">{formatNumber(terms.length, locale)}</span>
            {terms.map((term) => (
                <span key={term.id} className="inline-flex h-5 items-center rounded-md bg-muted px-2 text-muted-foreground">
                    {term.name[mainLocale] || term.slug}
                </span>
            ))}
            {/* oxlint-disable-next-line typescript/no-explicit-any -- Link href is locale-aware */}
            <Link href={routes.products.attribute.generate({ id: attributeId }) as any} className="text-link hover:underline">
                ({t("termsConfigure")})
            </Link>
        </div>
    );
}

interface EmptyListProps {
    hasSearch: boolean;
    totalAttributes: number;
    onClear: () => void;
}

function EmptyList({ hasSearch, totalAttributes, onClear }: EmptyListProps) {
    const t = useTranslations("Attributes.emptyList");
    const copy = totalAttributes === 0 && !hasSearch ? "empty" : "noResults";
    return (
        <WorkbenchEmptyList
            illustration="categories"
            noResults={copy === "noResults"}
            onClear={onClear}
            title={t(`${copy}.title`)}
            description={t(`${copy}.description`)}
        />
    );
}
