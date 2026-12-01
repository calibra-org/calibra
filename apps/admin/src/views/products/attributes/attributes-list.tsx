"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { Fragment, useState } from "react";

import { BulkSelectionBar } from "#/components/ui/bulk-selection-bar";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Skeleton } from "#/components/ui/skeleton";
import { ChevronDown, ChevronRight, Settings2, Sparkles } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useAttributeTerms } from "#/lib/queries/attributes";
import type { AdminAttribute } from "#/lib/types";
import { cn } from "#/lib/utils";

import { SortHeader } from "../_shared/sort-header";
import { workbenchListClass, workbenchScrollClass } from "../_shared/workbench-layout";
import { SlugChip } from "../_taxonomy-shared/slug-chip";
import {
    WorkbenchEmptyList,
    WorkbenchFooterCount,
    WorkbenchListHeader,
    WorkbenchRowActions,
    workbenchHeadRowClass,
    workbenchNameButtonClass,
    workbenchRowClass,
} from "../_taxonomy-shared/workbench-list-parts";

import type { AttributeSortKey } from "./attributes-view";

interface AttributesListProps {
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
    const t = useTranslations("Attributes");
    const tToolbar = useTranslations("Attributes.toolbar");
    const tTable = useTranslations("Attributes.table");
    const tOrderBy = useTranslations("Attributes.orderBy");
    const tBulk = useTranslations("Attributes.bulk");
    const [expandedId, setExpandedId] = useState<number | null>(null);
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

            {visibleRows.length === 0 ? (
                <EmptyList hasSearch={search.length > 0} totalAttributes={rows.length} />
            ) : (
                <div className={cn(workbenchScrollClass, "xl:fill-page:[&_thead]:bg-card")}>
                    <table className="w-full text-ui">
                        <thead>
                            <tr className={workbenchHeadRowClass}>
                                <th className="w-10 ps-4 pe-2">
                                    <Checkbox
                                        aria-label={tToolbar("selectAll")}
                                        checked={allVisibleSelected}
                                        onCheckedChange={onToggleAllSelected}
                                    />
                                </th>
                                <SortHeader
                                    label={tTable("name")}
                                    active={sortKey === "name"}
                                    direction={sortDir}
                                    onClick={() => onSort("name")}
                                />
                                <SortHeader
                                    label={tTable("slug")}
                                    active={sortKey === "slug"}
                                    direction={sortDir}
                                    onClick={() => onSort("slug")}
                                    className="hidden sm:table-cell"
                                />
                                <th className="hidden px-3 text-start font-medium sm:table-cell">{tTable("orderBy")}</th>
                                <th className="whitespace-nowrap px-3 text-start font-medium">{tTable("termsPreview")}</th>
                                <th className="w-px whitespace-nowrap pe-4">
                                    <span className="sr-only">{tTable("actions")}</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {visibleRows.map((row) => {
                                const isSelected = selectedIds.has(row.id);
                                const isActive = selectedId === row.id;
                                const isExpanded = expandedId === row.id;
                                const rowName = row.name[locale] || tTable("untitled");
                                return (
                                    <Fragment key={row.id}>
                                        <tr
                                            aria-selected={isActive || undefined}
                                            className={cn(workbenchRowClass(isActive || isSelected), isExpanded && "border-b-0")}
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
                                                <SlugChip value={row.code} />
                                            </td>
                                            <td className="hidden px-3 sm:table-cell">
                                                <span className="text-muted-foreground text-meta">{tOrderBy(row.orderBy)}</span>
                                            </td>
                                            <td className="whitespace-nowrap px-3">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setExpandedId((current) => (current === row.id ? null : row.id))
                                                    }
                                                    aria-expanded={isExpanded}
                                                    className="inline-flex items-center gap-1 text-muted-foreground text-meta hover:text-foreground"
                                                >
                                                    {isExpanded ? (
                                                        <ChevronDown className="size-3.5" aria-hidden="true" />
                                                    ) : (
                                                        <ChevronRight className="size-3.5" data-rtl-flip aria-hidden="true" />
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
                                                        asChild
                                                        type="button"
                                                        size="xs"
                                                        aria-label={tTable("termsAria", { name: rowName })}
                                                    >
                                                        {/* oxlint-disable-next-line typescript/no-explicit-any -- Link href is locale-aware */}
                                                        <Link href={`/products/attributes/${row.id}` as any}>
                                                            <Settings2 aria-hidden="true" />
                                                        </Link>
                                                    </IconButton>
                                                </WorkbenchRowActions>
                                            </td>
                                        </tr>
                                        {isExpanded && (
                                            <tr className="border-border/70 border-b bg-muted/40 last:border-b-0">
                                                <td colSpan={6} className="px-4 py-2">
                                                    <TermsRow attributeId={row.id} attributeName={rowName} locale={locale} />
                                                </td>
                                            </tr>
                                        )}
                                    </Fragment>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            <WorkbenchFooterCount total={rows.length}>
                {visibleRows.length === rows.length
                    ? t("footerCount.total", { total: formatNumber(rows.length, locale) })
                    : t("footerCount.partial", {
                          visible: formatNumber(visibleRows.length, locale),
                          total: formatNumber(rows.length, locale),
                      })}
            </WorkbenchFooterCount>
        </div>
    );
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
            <button type="button" onClick={() => void refetch()} className="text-destructive text-meta hover:underline">
                {t("termsLoadError")}
            </button>
        );
    }

    const terms = data;
    if (terms.length === 0) {
        return (
            // oxlint-disable-next-line typescript/no-explicit-any -- Link href is locale-aware
            <Link href={`/products/attributes/${attributeId}` as any} className="text-link text-meta hover:underline">
                {t("termsConfigureFor", { name: attributeName })}
            </Link>
        );
    }

    return (
        <div className="flex flex-wrap items-center gap-1 text-meta">
            <span className="me-1 text-muted-foreground tabular-nums">{formatNumber(terms.length, locale)}</span>
            {terms.map((term) => (
                <span key={term.id} className="inline-flex h-5 items-center rounded-sm bg-secondary px-1.5 text-foreground">
                    {term.name[locale] || term.slug}
                </span>
            ))}
            {/* oxlint-disable-next-line typescript/no-explicit-any -- Link href is locale-aware */}
            <Link href={`/products/attributes/${attributeId}` as any} className="text-link hover:underline">
                ({t("termsConfigure")})
            </Link>
        </div>
    );
}

interface EmptyListProps {
    hasSearch: boolean;
    totalAttributes: number;
}

function EmptyList({ hasSearch, totalAttributes }: EmptyListProps) {
    const t = useTranslations("Attributes.emptyList");
    const copy = totalAttributes === 0 && !hasSearch ? "empty" : "noResults";
    return (
        <WorkbenchEmptyList
            icon={Sparkles}
            noResults={copy === "noResults"}
            title={t(`${copy}.title`)}
            description={t(`${copy}.description`)}
        />
    );
}
