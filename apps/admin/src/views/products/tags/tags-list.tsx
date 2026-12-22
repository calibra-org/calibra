"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { CountTabs } from "#/components/CountTabs";
import { useEditingLocale } from "#/components/localized";
import { BulkSelectionBar } from "#/components/ui/bulk-selection-bar";
import { IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { DataGridCellCount } from "#/components/ui/data-grid/cells";
import { Input } from "#/components/ui/input";
import { TableHead } from "#/components/ui/table";
import { Pencil, Search, Trash2, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { AdminTag } from "#/lib/types";
import { cn } from "#/lib/utils";

import { SortHeader } from "../_shared/sort-header";
import { workbenchListClass, workbenchScrollClass } from "../_shared/workbench-layout";
import { useWorkbenchLoading, WorkbenchLoadingColumns, WorkbenchLoadingRows } from "../_shared/workbench-loading";
import { SlugChip } from "../_taxonomy-shared/slug-chip";
import { WorkbenchEmptyList, workbenchRowOpen } from "../_taxonomy-shared/workbench-list-parts";

import type { TagFilterMode, TagSortKey, TagsStats } from "./tags-view";

/** The real row's cells, for the loading rows. */
const ROW_CELLS = [
    "w-10 ps-4 pe-2",
    "max-w-0 px-3",
    "hidden max-w-0 px-3 sm:table-cell",
    "px-3 text-end",
    "w-px whitespace-nowrap pe-4 ps-2 text-end",
];

interface TagsListProps {
    /** The first load: the header over loading rows, as many as the list held last time. */
    isLoading: boolean;
    rows: AdminTag[];
    visibleRows: AdminTag[];
    selectedId: number | null;
    selectedIds: Set<number>;
    search: string;
    filter: TagFilterMode;
    sortKey: TagSortKey;
    sortDir: "asc" | "desc";
    stats: TagsStats;
    locale: Locale;
    onSearchChange: (value: string) => void;
    onFilterChange: (value: TagFilterMode) => void;
    onSort: (key: TagSortKey) => void;
    onSelectRow: (id: number) => void;
    onToggleSelected: (id: number) => void;
    onToggleAllSelected: () => void;
    onClearSelected: () => void;
    onBulkDelete: () => void;
    onEdit: (id: number) => void;
    onDelete: (id: number) => void;
}

/**
 * The list pane. Renders the toolbar (search, filter pills, bulk-action bar) plus a sortable
 * table of tag rows. Selection state is hoisted to the parent so the inspector can react to
 * row clicks without an extra round of mounting and so bulk operations live in one place.
 */
export function TagsList({
    isLoading,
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
}: TagsListProps) {
    const mainLocale = useEditingLocale().mainLocale as Locale;
    const t = useTranslations("Tags");
    const tToolbar = useTranslations("Tags.toolbar");
    const tTable = useTranslations("Tags.table");
    const tBulk = useTranslations("Tags.bulk");
    const {
        headRef,
        rows: loadingRows,
        widths,
    } = useWorkbenchLoading(isLoading, search.length > 0 || filter !== "all", rows.length);
    const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((row) => selectedIds.has(row.id));

    const filters: { key: TagFilterMode; label: string; count: number | undefined }[] = [
        { key: "all", label: tToolbar("filters.all"), count: isLoading ? undefined : stats.total },
        { key: "popular", label: tToolbar("filters.popular"), count: isLoading ? undefined : stats.popular },
        { key: "unused", label: tToolbar("filters.unused"), count: isLoading ? undefined : stats.unused },
    ];

    return (
        <div className={cn(workbenchListClass, "gap-0 p-0")}>
            <div className="flex flex-col gap-2 border-border border-b px-3 pt-1 pb-2">
                <CountTabs
                    placement="card"
                    tabs={filters}
                    value={filter}
                    onChange={onFilterChange}
                    locale={locale}
                    aria-label={tToolbar("filtersLabel")}
                />
                <SearchField search={search} onSearchChange={onSearchChange} />
            </div>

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
                        hasSearch={search.length > 0 || filter !== "all"}
                        totalTags={rows.length}
                        onClear={() => {
                            onSearchChange("");
                            onFilterChange("all");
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
                        {isLoading ? (
                            <WorkbenchLoadingRows count={loadingRows} cells={ROW_CELLS} />
                        ) : (
                            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- delegated row click; each row keeps its focusable name button for keyboard users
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
                                            className={cn(
                                                "group/row h-11 cursor-pointer border-border-subtle border-b transition-colors duration-150 last:border-b-0 hover:duration-0 [&>td>*]:align-middle",
                                                isActive || isSelected ? "bg-selected" : "hover:bg-accent",
                                            )}
                                        >
                                            <td className="w-10 ps-4 pe-2">
                                                <Checkbox
                                                    aria-label={tToolbar("selectRow", { name })}
                                                    checked={isSelected}
                                                    onCheckedChange={() => onToggleSelected(row.id)}
                                                />
                                            </td>
                                            <td className="max-w-0 px-3">
                                                <button
                                                    type="button"
                                                    onClick={() => onSelectRow(row.id)}
                                                    title={name}
                                                    className="block max-w-full truncate rounded-sm text-start font-medium text-foreground outline-none underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring"
                                                >
                                                    {name}
                                                </button>
                                            </td>
                                            <td className="hidden max-w-0 px-3 sm:table-cell">
                                                <SlugChip value={row.slug[mainLocale] ?? ""} />
                                            </td>
                                            <td className="px-3 text-end">
                                                <DataGridCellCount value={row.productCount} locale={locale} />
                                            </td>
                                            <td className="w-px whitespace-nowrap pe-4 ps-2 text-end">
                                                {/** Row actions stay out of the way until the row is hovered or focused (spec §4.6); touch shows them. */}
                                                <div
                                                    className={cn(
                                                        "inline-flex items-center gap-0.5 opacity-0 transition-opacity duration-150 pointer-coarse:opacity-100",
                                                        "group-focus-within/row:opacity-100 group-hover/row:opacity-100",
                                                        isActive && "opacity-100",
                                                    )}
                                                >
                                                    <IconButton
                                                        type="button"
                                                        size="xs"
                                                        aria-label={tTable("editAria", { name })}
                                                        onClick={() => onEdit(row.id)}
                                                    >
                                                        <Pencil aria-hidden="true" />
                                                    </IconButton>
                                                    <IconButton
                                                        type="button"
                                                        size="xs"
                                                        tone="danger"
                                                        aria-label={tTable("deleteAria", { name })}
                                                        onClick={() => onDelete(row.id)}
                                                    >
                                                        <Trash2 aria-hidden="true" />
                                                    </IconButton>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        )}
                    </table>
                </div>
            )}

            <FooterCount
                visible={isLoading ? loadingRows : visibleRows.length}
                total={isLoading ? loadingRows : rows.length}
                locale={locale}
                t={t}
            />
        </div>
    );
}

function SearchField({ search, onSearchChange }: { search: string; onSearchChange: (value: string) => void }) {
    const t = useTranslations("Tags.toolbar");
    return (
        <div className="relative w-full sm:w-60">
            <Search
                className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
            />
            <Input
                value={search}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchPlaceholder")}
                className="h-7 ps-8 pe-8"
            />
            {search.length > 0 && (
                <IconButton
                    type="button"
                    size="xs"
                    tooltip={false}
                    aria-label={t("clearSearch")}
                    onClick={() => onSearchChange("")}
                    className="absolute end-0.5 top-1/2 -translate-y-1/2"
                >
                    <X aria-hidden="true" />
                </IconButton>
            )}
        </div>
    );
}

interface FooterCountProps {
    visible: number;
    total: number;
    locale: Locale;
    t: ReturnType<typeof useTranslations<"Tags">>;
}

function FooterCount({ visible, total, locale, t }: FooterCountProps) {
    if (total === 0) return null;
    if (visible === total) {
        return (
            <p className="border-border border-t px-4 py-2 text-meta text-muted-foreground">
                {t("footerCount.total", { total: formatNumber(total, locale) })}
            </p>
        );
    }
    return (
        <p className="border-border border-t px-4 py-2 text-meta text-muted-foreground">
            {t("footerCount.partial", {
                visible: formatNumber(visible, locale),
                total: formatNumber(total, locale),
            })}
        </p>
    );
}

interface EmptyListProps {
    hasSearch: boolean;
    totalTags: number;
    onClear: () => void;
}

function EmptyList({ hasSearch, totalTags, onClear }: EmptyListProps): ReactNode {
    const t = useTranslations("Tags.emptyList");
    const copy = totalTags === 0 && !hasSearch ? "empty" : "noResults";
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
