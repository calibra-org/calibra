"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Button } from "#/components/ui/button";
import { DateFilterChip } from "#/components/ui/date-picker/filter-chip";
import type { DateFilterValue } from "#/components/ui/date-picker/types";
import { SearchField } from "#/components/ui/search-field";
import { RefreshCw, X } from "#/icons";
import { cn } from "#/lib/utils";

import { DataTableFacetedFilter } from "./data-table-faceted-filter";
import { DataTableFilterPanel, type FilterPanelLabels } from "./data-table-filter-panel";
import type { FilterChip } from "./empty-filters";
import type { DateFacetDef, FacetedFilterDef, ToggleFilterDef } from "./types";

interface DataTableToolbarProps {
    searchPlaceholder: string;
    q: string;
    onQChange: (value: string) => void;
    facets?: FacetedFilterDef[];
    facetValues: Record<string, string[]>;
    onFacetValuesChange: (key: string, values: string[]) => void;
    toggles?: ToggleFilterDef[];
    toggleValues?: Record<string, boolean>;
    onToggleChange?: (key: string, value: boolean) => void;
    /** Date-picker filter chips. Renders one {@link DateFilterChip} per entry. */
    dateFacets?: DateFacetDef[];
    dateFacetValues?: Record<string, DateFilterValue | null>;
    onDateFacetChange?: (key: string, value: DateFilterValue | null) => void;
    /** Locale forwarded to the date chips (operator labels + calendar selection). */
    locale?: "fa" | "en";
    hasActiveFilters: boolean;
    onClearAll: () => void;
    onRefresh?: () => void;
    rightSlot?: ReactNode;
    labels: {
        clearAll: string;
        refresh: string;
        selectedCount: (n: number) => string;
        clearFilter: string;
    };
    /**
     * Debounce in ms before `onQChange` fires. Keystrokes inside the window are coalesced into a
     * single update so each character doesn't kick off a new network round-trip.
     */
    searchDebounceMs?: number;
    /**
     * Opt into the consolidated {@link DataTableFilterPanel} — one "Filter" button opening a
     * master–detail popup — instead of a chip per facet. Pass the panel's translated labels to
     * enable it. Left unset, the toolbar keeps rendering the per-facet chips, so a page migrates on
     * its own schedule rather than all five list pages changing at once.
     */
    filterPanel?: FilterPanelLabels;
    /**
     * The active filters as removable chips, shown in a row under the toolbar with «پاک کردن همه» at
     * its end — the same array the grid's `activeFilterChips` gets (`buildFilterChips`, plus a status
     * tab chip), so the toolbar and the empty state always name the same filters. With chips given,
     * the clear-all button moves from the toolbar row into the chip row. A record scope is not a chip:
     * it has its own {@link ListScopeBar} above the tabs.
     */
    chips?: FilterChip[];
}

/**
 * Toolbar band that sits above the table body. Contains the debounced search box, the faceted
 * filter row, the active-filter chips, and an end-aligned right slot (typically the view options
 * popover + refresh button). The component is uncontrolled internally for the search input
 * only — every other piece of state is driven by props so the consumer stays the source of truth.
 */
export function DataTableToolbar({
    searchPlaceholder,
    q,
    onQChange,
    facets = [],
    facetValues,
    onFacetValuesChange,
    toggles = [],
    toggleValues = {},
    onToggleChange,
    dateFacets = [],
    dateFacetValues = {},
    onDateFacetChange,
    locale = "fa",
    hasActiveFilters,
    onClearAll,
    onRefresh,
    rightSlot,
    labels,
    searchDebounceMs = 250,
    filterPanel,
    chips,
}: DataTableToolbarProps) {
    const chipRow = chips !== undefined;
    const row = (
        <div className="flex flex-wrap items-center gap-2">
            <SearchField
                value={q}
                onValueChange={onQChange}
                placeholder={searchPlaceholder}
                debounceMs={searchDebounceMs}
                className="flex-1 basis-full sm:max-w-80 sm:flex-none sm:basis-72"
            />

            {filterPanel !== undefined ? (
                <DataTableFilterPanel
                    facets={facets}
                    facetValues={facetValues}
                    onFacetValuesChange={onFacetValuesChange}
                    toggles={toggles}
                    toggleValues={toggleValues}
                    onToggleChange={onToggleChange}
                    onClearAll={onClearAll}
                    labels={filterPanel}
                />
            ) : (
                facets.map((facet) => (
                    <DataTableFacetedFilter
                        key={facet.paramKey}
                        facet={facet}
                        selected={facetValues[facet.paramKey] ?? []}
                        onChange={(next) => onFacetValuesChange(facet.paramKey, next)}
                        clearLabel={labels.clearFilter}
                        selectedLabelFormat={labels.selectedCount}
                    />
                ))
            )}

            {dateFacets.map((facet) => (
                <DateFilterChip
                    key={facet.paramKey}
                    fieldLabel={facet.label}
                    value={dateFacetValues[facet.paramKey] ?? null}
                    onChange={(next) => onDateFacetChange?.(facet.paramKey, next)}
                    locale={locale}
                    calendar={facet.calendar === "auto" ? undefined : facet.calendar}
                    allowedOperators={facet.allowedOperators}
                    allowedGranularities={facet.allowedGranularities}
                />
            ))}

            {(filterPanel !== undefined ? [] : toggles).map((toggle) => {
                const active = toggleValues[toggle.paramKey] === true;
                return (
                    <button
                        key={toggle.paramKey}
                        type="button"
                        onClick={() => onToggleChange?.(toggle.paramKey, !active)}
                        className={cn(
                            "inline-flex h-7 items-center gap-2 rounded-md border border-input border-dashed bg-field px-2.5 text-ui outline-none transition-colors",
                            "hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
                            active &&
                                "border-accent-subtle-border border-solid bg-accent-subtle text-accent-subtle-foreground hover:bg-accent-subtle",
                        )}
                        aria-pressed={active}
                    >
                        {toggle.icon}
                        <span>{toggle.label}</span>
                    </button>
                );
            })}

            {hasActiveFilters && !chipRow && (
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onClearAll}
                    className="px-2 text-meta text-muted-foreground hover:text-foreground"
                >
                    <X className="size-3.5" aria-hidden="true" />
                    {labels.clearAll}
                </Button>
            )}

            <div className="ms-auto flex items-center gap-1.5">
                {rightSlot}
                {onRefresh !== undefined && (
                    <Button variant="ghost" size="icon-sm" onClick={onRefresh} aria-label={labels.refresh} title={labels.refresh}>
                        <RefreshCw className="size-4" aria-hidden="true" />
                    </Button>
                )}
            </div>
        </div>
    );
    if (!chipRow) return row;
    return (
        <div className="flex flex-col gap-2">
            {row}
            <ActiveFilterChips chips={chips} onClearAll={onClearAll} clearAllLabel={labels.clearAll} />
        </div>
    );
}

/**
 * The active filters as a row of removable chips (spec §6.2: `h-6 rounded-md border
 * border-border-strong bg-card text-meta` with a ×), and «پاک کردن همه» at its end once two or more
 * are on. Renders nothing with no chips, so a list with no filters keeps a one-row toolbar. Labels
 * come pre-resolved (`buildFilterChips`), so the chip stays presentation-only.
 */
export function ActiveFilterChips({
    chips,
    onClearAll,
    clearAllLabel,
}: {
    chips: readonly FilterChip[];
    onClearAll?: () => void;
    clearAllLabel?: string;
}) {
    const t = useTranslations("DataGrid");
    if (chips.length === 0) return null;
    return (
        <ul className="flex flex-wrap items-center gap-1.5" aria-label={t("activeFilters")} data-slot="active-filter-chips">
            {chips.map((chip) => (
                <li
                    key={chip.key}
                    className="inline-flex h-6 max-w-72 items-center gap-1 rounded-md border border-border-strong bg-card ps-2 pe-0.5 text-foreground text-meta"
                >
                    <span className="min-w-0 truncate">{chip.label}</span>
                    <button
                        type="button"
                        onClick={chip.onRemove}
                        className="grid size-5 shrink-0 place-items-center rounded-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={t("removeFilter")}
                    >
                        <X className="size-3" aria-hidden="true" />
                    </button>
                </li>
            ))}
            {onClearAll !== undefined && clearAllLabel !== undefined && chips.length > 1 ? (
                <li>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onClearAll}
                        className="h-6 px-2 text-meta text-muted-foreground hover:text-foreground"
                    >
                        {clearAllLabel}
                    </Button>
                </li>
            ) : null}
        </ul>
    );
}
