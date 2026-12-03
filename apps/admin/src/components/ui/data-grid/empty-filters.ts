import { createElement, Fragment, type ReactNode } from "react";

import type { FacetedFilterDef, ToggleFilterDef } from "./types";

/** One active filter, as the empty state names it: a label and the way to drop just that filter. */
export interface FilterChip {
    key: string;
    label: ReactNode;
    onRemove: () => void;
}

interface BuildFilterChipsInput {
    /** Current search text and its setter. The chip quotes the text. */
    q?: string;
    onQChange?: (next: string) => void;
    facets?: readonly FacetedFilterDef[];
    facetValues?: Record<string, string[]>;
    onFacetValuesChange?: (key: string, values: string[]) => void;
    toggles?: readonly ToggleFilterDef[];
    toggleValues?: Record<string, boolean>;
    onToggleChange?: (key: string, value: boolean) => void;
}

/**
 * Builds the removable chips for every active filter of a toolbar-driven list: the search text,
 * each selected facet option ("Stock: Out of stock"), and each toggle that is on. Takes the same
 * state the toolbar takes, so a page hands both the same values and they never disagree.
 */
export function buildFilterChips(input: BuildFilterChipsInput): FilterChip[] {
    const chips: FilterChip[] = [];
    const { q, onQChange } = input;
    if (q !== undefined && q.length > 0 && onQChange !== undefined) {
        /** `<bdi>` isolates the query so its quotes stay paired inside a right-to-left chip. */
        chips.push({ key: "q", label: createElement("bdi", null, `“${q}”`), onRemove: () => onQChange("") });
    }
    const values = input.facetValues ?? {};
    for (const facet of input.facets ?? []) {
        const selected = values[facet.paramKey] ?? [];
        for (const value of selected) {
            const option = facet.options.find((o) => o.value === value);
            chips.push({
                key: `${facet.paramKey}:${value}`,
                /** `createElement`, not JSX, keeps this a plain `.ts` module the unit suite can import. */
                label: createElement(
                    Fragment,
                    null,
                    createElement("span", { className: "text-muted-foreground" }, `${facet.label}:`),
                    " ",
                    option?.label ?? value,
                ),
                onRemove: () =>
                    input.onFacetValuesChange?.(
                        facet.paramKey,
                        selected.filter((v) => v !== value),
                    ),
            });
        }
    }
    for (const toggle of input.toggles ?? []) {
        if (input.toggleValues?.[toggle.paramKey] !== true) continue;
        chips.push({
            key: `toggle:${toggle.paramKey}`,
            label: toggle.label,
            onRemove: () => input.onToggleChange?.(toggle.paramKey, false),
        });
    }
    return chips;
}
