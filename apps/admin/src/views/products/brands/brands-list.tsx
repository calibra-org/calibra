"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { useEditingLocale } from "#/components/localized";
import { BulkSelectionBar } from "#/components/ui/bulk-selection-bar";
import { Checkbox } from "#/components/ui/checkbox";
import { DataGridCellCount, DataGridCellImage } from "#/components/ui/data-grid/cells";
import { TableHead } from "#/components/ui/table";
import { formatNumber } from "#/lib/format";
import type { AdminBrand } from "#/lib/types";
import { cn } from "#/lib/utils";

import { SortHeader } from "../_shared/sort-header";
import { workbenchListClass, workbenchScrollClass } from "../_shared/workbench-layout";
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

import type { BrandFilterMode, BrandSortKey, BrandsStats } from "./brands-view";

interface BrandsListProps {
    rows: AdminBrand[];
    visibleRows: AdminBrand[];
    selectedId: number | null;
    selectedIds: Set<number>;
    search: string;
    filter: BrandFilterMode;
    sortKey: BrandSortKey;
    sortDir: "asc" | "desc";
    stats: BrandsStats;
    locale: Locale;
    onSearchChange: (value: string) => void;
    onFilterChange: (value: BrandFilterMode) => void;
    onSort: (key: BrandSortKey) => void;
    onSelectRow: (id: number) => void;
    onToggleSelected: (id: number) => void;
    onToggleAllSelected: () => void;
    onClearSelected: () => void;
    onBulkDelete: () => void;
    onEdit: (id: number) => void;
    onDelete: (id: number) => void;
}

/**
 * The list pane. Mirrors the Tags list — toolbar (search + filter pills) + sortable table
 * with bulk-select checkboxes and hover-only row actions. Each row carries a logo thumbnail
 * (or a placeholder when none is set).
 */
export function BrandsList({
    rows,
    visibleRows,
    selectedId,
    selectedIds,
    search,
    filter,
    sortKey,
    sortDir,
    stats,
    locale,
    onSearchChange,
    onFilterChange,
    onSort,
    onSelectRow,
    onToggleSelected,
    onToggleAllSelected,
    onClearSelected,
    onBulkDelete,
    onEdit,
    onDelete,
}: BrandsListProps) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("Brands");
    const tToolbar = useTranslations("Brands.toolbar");
    const tTable = useTranslations("Brands.table");
    const tBulk = useTranslations("Brands.bulk");
    const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((row) => selectedIds.has(row.id));

    const filters: { key: BrandFilterMode; label: string; count: number }[] = [
        { key: "all", label: tToolbar("filters.all"), count: stats.total },
        { key: "withProducts", label: tToolbar("filters.withProducts"), count: stats.withProducts },
        { key: "empty", label: tToolbar("filters.empty"), count: stats.empty },
    ];

    return (
        <div className={cn(workbenchListClass, "gap-0 p-0")}>
            <WorkbenchListHeader
                tabs={filters}
                filter={filter}
                onFilterChange={onFilterChange}
                filtersLabel={tToolbar("filtersLabel")}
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
                <EmptyList
                    hasSearch={search.length > 0 || filter !== "all"}
                    totalBrands={rows.length}
                    onClear={() => {
                        onSearchChange("");
                        onFilterChange("all");
                    }}
                />
            ) : (
                <div className={workbenchScrollClass}>
                    <table className="w-full text-ui">
                        <thead>
                            <tr>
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
                                    label={tTable("slug")}
                                    active={sortKey === "slug"}
                                    direction={sortDir}
                                    onClick={() => onSort("slug")}
                                    className="hidden sm:table-cell"
                                />
                                <SortHeader
                                    label={tTable("productCount")}
                                    active={sortKey === "productCount"}
                                    direction={sortDir}
                                    onClick={() => onSort("productCount")}
                                    className="text-end"
                                />
                                <TableHead className="w-px whitespace-nowrap pe-4">
                                    <span className="sr-only">{tTable("actions")}</span>
                                </TableHead>
                            </tr>
                        </thead>
                        {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- delegated row click; each row keeps its focusable name button for keyboard users */}
                        <tbody onClick={workbenchRowOpen(onSelectRow)}>
                            {visibleRows.map((row) => {
                                const isSelected = selectedIds.has(row.id);
                                const isActive = selectedId === row.id;
                                const name = row.name[mainLocale] || tTable("untitled");
                                return (
                                    <tr
                                        key={row.id}
                                        data-row-id={row.id}
                                        aria-selected={isActive || undefined}
                                        className={workbenchRowClass(isActive || isSelected)}
                                    >
                                        <td className="w-10 ps-4 pe-2">
                                            <Checkbox
                                                aria-label={tToolbar("selectRow", { name })}
                                                checked={isSelected}
                                                onCheckedChange={() => onToggleSelected(row.id)}
                                            />
                                        </td>
                                        <td className="max-w-0 px-3">
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                {/** The logo tile (28px, `object-contain` so wide logos sit whole) yields its width on phones. */}
                                                <span className="hidden sm:contents">
                                                    <DataGridCellImage
                                                        src={row.logoUrl}
                                                        alt={row.name[mainLocale] ?? ""}
                                                        size={7}
                                                    />
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => onSelectRow(row.id)}
                                                    title={name}
                                                    className={workbenchNameButtonClass}
                                                >
                                                    {name}
                                                </button>
                                            </div>
                                        </td>
                                        <td className="hidden max-w-0 px-3 sm:table-cell">
                                            <SlugChip value={row.slug[mainLocale] ?? ""} />
                                        </td>
                                        <td className="px-3 text-end">
                                            <DataGridCellCount value={row.productCount} locale={locale} />
                                        </td>
                                        <td className="w-px whitespace-nowrap ps-2 pe-4 text-end">
                                            <WorkbenchRowActions
                                                pinned={isActive}
                                                editLabel={tTable("editAria", { name })}
                                                deleteLabel={tTable("deleteAria", { name })}
                                                onEdit={() => onEdit(row.id)}
                                                onDelete={() => onDelete(row.id)}
                                            />
                                        </td>
                                    </tr>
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

interface EmptyListProps {
    hasSearch: boolean;
    totalBrands: number;
    onClear: () => void;
}

function EmptyList({ hasSearch, totalBrands, onClear }: EmptyListProps) {
    const t = useTranslations("Brands.emptyList");
    const copy = totalBrands === 0 && !hasSearch ? "empty" : "noResults";
    return (
        <WorkbenchEmptyList
            illustration="products"
            noResults={copy === "noResults"}
            onClear={onClear}
            title={t(`${copy}.title`)}
            description={t(`${copy}.description`)}
        />
    );
}
