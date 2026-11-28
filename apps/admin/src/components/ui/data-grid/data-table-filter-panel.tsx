"use client";

/**
 * Bridges the toolbar's existing {@link FacetedFilterDef} / {@link ToggleFilterDef} arrays onto the
 * composable {@link Filters} panel — one "Filter" button opening a rail of categories beside a
 * detail pane, instead of a row of one-popover-per-facet chips that wraps onto three lines.
 *
 * The bridge is deliberate: `Filters` is schemaless and composed, but every list page already
 * describes its facets as data, and those descriptions drive the URL contract the API reads. So this
 * component owns the translation in one place — the panel stays schemaless, the pages keep their
 * param shape, and adopting it elsewhere is a prop swap rather than a rewrite.
 */
import { type ReactElement, useCallback, useMemo } from "react";

import { Filters } from "#/components/ui/filters";
import type { FilterState } from "#/components/ui/filters";

import type { FacetedFilterDef, ToggleFilterDef } from "./types";

/** Translated strings the panel needs; supplied by the page so every locale stays in its catalog. */
export interface FilterPanelLabels {
    /** Trigger label, e.g. "Filter". */
    trigger: string;
    /** Accessible name for the popup. */
    panel: string;
    /** Accessible name for the category rail. */
    categories: string;
    /** Accessible name for the detail pane. */
    options: string;
    /** Placeholder for a facet's in-panel search box. */
    searchPlaceholder: string;
    /** Shown when a facet has no options at all. */
    empty: string;
    /** Footer clear-all action. */
    clearAll: string;
    /** Footer summary, given the number of applied rules. */
    summary: (count: number) => string;
    /** Screen-reader sentence for the trigger's count badge. */
    appliedCount: (count: number) => string;
    /** Screen-reader sentence for a rail item's count badge. */
    selectedCount: (count: number) => string;
}

interface DataTableFilterPanelProps {
    facets: FacetedFilterDef[];
    facetValues: Record<string, string[]>;
    onFacetValuesChange: (key: string, values: string[]) => void;
    toggles?: ToggleFilterDef[];
    toggleValues?: Record<string, boolean>;
    onToggleChange?: (key: string, value: boolean) => void;
    /**
     * Clears every filter in one write. Required rather than derived: clearing means resetting a
     * dozen params at once, and calling each single-field setter in a loop does **not** compose —
     * they each start from the same URL and clobber one another, so nothing lands. The page already
     * owns an atomic reset (`resetFilters`); this prop borrows it instead of forking the logic.
     */
    onClearAll: () => void;
    labels: FilterPanelLabels;
}

/** Plain text for search + the accessible name; facet labels are `ReactNode` for icon composition. */
function optionText(label: unknown, fallback: string): string {
    return typeof label === "string" ? label : typeof label === "number" ? String(label) : fallback;
}

export function DataTableFilterPanel({
    facets,
    facetValues,
    onFacetValuesChange,
    toggles = [],
    toggleValues = {},
    onToggleChange,
    onClearAll,
    labels,
}: DataTableFilterPanelProps): ReactElement {
    /**
     * Project the page's param state onto the panel's rule list. The panel is fully controlled from
     * the URL this way, so back/forward and a shared link reopen with the same selection.
     */
    const value = useMemo<FilterState>(() => {
        const rules: FilterState = [];
        for (const facet of facets) {
            const selected = facetValues[facet.paramKey] ?? [];
            if (selected.length === 0) continue;
            if (facet.multiple === false) rules.push({ field: facet.paramKey, operator: "eq", value: selected[0] as string });
            else rules.push({ field: facet.paramKey, operator: "in", value: selected });
        }
        for (const toggle of toggles) {
            if (toggleValues[toggle.paramKey] === true) rules.push({ field: toggle.paramKey, operator: "isTrue" });
        }
        return rules;
    }, [facets, facetValues, toggles, toggleValues]);

    const toggleKeys = useMemo(() => new Set(toggles.map((toggle) => toggle.paramKey)), [toggles]);

    /**
     * Map a committed rule list back onto the page's setters. Routing on `details.field` keeps each
     * edit a single param write — writing every field on every keystroke would churn the URL and
     * refetch facets that did not change.
     */
    const onValueChange = useCallback(
        (next: FilterState, details: { field?: string; reason: string }) => {
            if (details.reason === "clear") {
                onClearAll();
                return;
            }
            const field = details.field;
            if (field === undefined) return;
            const rule = next.find((entry) => entry.field === field);
            if (toggleKeys.has(field)) {
                onToggleChange?.(field, rule !== undefined);
                return;
            }
            if (rule === undefined) {
                onFacetValuesChange(field, []);
                return;
            }
            const raw = (rule as { value?: unknown }).value;
            onFacetValuesChange(field, Array.isArray(raw) ? raw.map(String) : [String(raw)]);
        },
        [toggleKeys, onFacetValuesChange, onToggleChange, onClearAll],
    );

    /**
     * When any rail row carries an icon, every row reserves the same fixed slot so the labels
     * share one start edge instead of a ragged column.
     */
    const railHasIcons = toggles.some((toggle) => toggle.icon !== undefined);
    /**
     * Size the panel to its tallest column (rail rows vs. the longest option list, ~2.25rem per
     * row) instead of a fixed 24rem, so a filter set with three facets doesn't open mostly blank.
     */
    const panelRows = Math.max(
        facets.length + toggles.length,
        ...facets.map((facet) => facet.options.length + (facet.options.length > 8 ? 1.5 : 0)),
        1,
    );
    const panelHeight = `min(${Math.min(24, panelRows * 2.25 + 1)}rem, 60dvh)`;

    return (
        <Filters.Root value={value} onValueChange={onValueChange}>
            <Filters.Menu>
                <Filters.MenuTrigger>
                    <Filters.TriggerIcon />
                    <Filters.TriggerLabel>{labels.trigger}</Filters.TriggerLabel>
                    <Filters.Count label={labels.appliedCount} />
                </Filters.MenuTrigger>
                <Filters.MenuPanel label={labels.panel}>
                    <div className="flex min-h-0" style={{ height: panelHeight }}>
                        <Filters.Rail label={labels.categories}>
                            {facets.map((facet) => (
                                <Filters.RailItem key={facet.paramKey} facet={facet.paramKey}>
                                    {railHasIcons ? <Filters.RailItem.Icon className="size-3.5" /> : null}
                                    <Filters.RailItem.Label>{facet.label}</Filters.RailItem.Label>
                                    <Filters.RailItem.Count label={labels.selectedCount} />
                                    <Filters.RailItem.Chevron />
                                </Filters.RailItem>
                            ))}
                            {toggles.map((toggle) => (
                                <Filters.RailItem key={toggle.paramKey} facet={toggle.paramKey}>
                                    {railHasIcons ? (
                                        <Filters.RailItem.Icon className="size-3.5">{toggle.icon}</Filters.RailItem.Icon>
                                    ) : null}
                                    <Filters.RailItem.Label>{toggle.label}</Filters.RailItem.Label>
                                    <Filters.RailItem.Count label={labels.selectedCount} />
                                    <Filters.RailItem.Chevron />
                                </Filters.RailItem>
                            ))}
                        </Filters.Rail>

                        <Filters.Detail label={labels.options}>
                            {facets.map((facet) => {
                                const List = facet.multiple === false ? Filters.RadioOptions : Filters.CheckboxOptions;
                                /** Search only earns its space once scanning the list stops being instant. */
                                const searchable = facet.options.length > 8;
                                return (
                                    <Filters.Facet key={facet.paramKey} facet={facet.paramKey}>
                                        {searchable ? <Filters.Search placeholder={labels.searchPlaceholder} /> : null}
                                        {facet.options.length === 0 ? (
                                            <Filters.Empty>{labels.empty}</Filters.Empty>
                                        ) : (
                                            <List>
                                                {facet.options.map((option) => (
                                                    <Filters.Option
                                                        key={option.value}
                                                        value={option.value}
                                                        label={optionText(option.label, option.value)}
                                                    >
                                                        {option.icon !== undefined ? (
                                                            <Filters.Option.Icon>{option.icon}</Filters.Option.Icon>
                                                        ) : null}
                                                        <Filters.Option.Label>{option.label}</Filters.Option.Label>
                                                        {option.count !== undefined ? (
                                                            <Filters.Option.Count>{option.count}</Filters.Option.Count>
                                                        ) : null}
                                                    </Filters.Option>
                                                ))}
                                            </List>
                                        )}
                                    </Filters.Facet>
                                );
                            })}
                            {toggles.map((toggle) => (
                                <Filters.Facet key={toggle.paramKey} facet={toggle.paramKey}>
                                    <Filters.Boolean label={toggle.label} />
                                </Filters.Facet>
                            ))}
                        </Filters.Detail>
                    </div>

                    <Filters.Footer>
                        <Filters.Summary>{labels.summary}</Filters.Summary>
                        <Filters.Spacer />
                        <Filters.Clear>{labels.clearAll}</Filters.Clear>
                    </Filters.Footer>
                </Filters.MenuPanel>
            </Filters.Menu>
        </Filters.Root>
    );
}
