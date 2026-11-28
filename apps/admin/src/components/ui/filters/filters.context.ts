"use client";

/**
 * The two contexts `Filters.Root` publishes, split on purpose: `config` (actions + meta) is stable
 * across edits, while `state` changes on every keystroke. A control that only dispatches — the
 * footer's Apply, an option's toggle — subscribes to `config` alone and doesn't re-render when an
 * unrelated facet changes.
 */
import { createContext, use } from "react";

import type { FilterState } from "./filters.model";
import type { ApplyMode, FiltersStore } from "./filters.state";

/** The stable half: the store actions and the panel's mode. */
export interface FiltersConfigValue {
    actions: FiltersStore["actions"];
    meta: { applyMode: ApplyMode };
}

/** The volatile half: the live draft/applied state. */
export interface FiltersStateValue {
    draft: FilterState;
    applied: FilterState;
    isDirty: boolean;
}

/** Both halves, for consumers that want the whole picture. */
export interface FiltersContextValue extends FiltersConfigValue {
    state: FiltersStateValue;
}

const FiltersConfigContext = createContext<FiltersConfigValue | null>(null);
const FiltersStateContext = createContext<FiltersStateValue | null>(null);

export const FiltersConfigProvider = FiltersConfigContext.Provider;
export const FiltersStateProvider = FiltersStateContext.Provider;

/** Read the stable config, throwing a named error outside `Filters.Root`. */
export function useFiltersConfig(part: string): FiltersConfigValue {
    const context = use(FiltersConfigContext);
    if (context === null) throw new Error(`Filters.${part} must be rendered inside <Filters.Root>.`);
    return context;
}

/** Read the live state, throwing a named error outside `Filters.Root`. */
export function useFiltersState(part: string): FiltersStateValue {
    const context = use(FiltersStateContext);
    if (context === null) throw new Error(`Filters.${part} must be rendered inside <Filters.Root>.`);
    return context;
}

/** The whole context — state plus actions. The headless read path for consumers. */
export function useFilters(): FiltersContextValue {
    const config = useFiltersConfig("useFilters");
    const state = useFiltersState("useFilters");
    return { ...config, state };
}

/** Just the actions, for a control that dispatches without reading. */
export function useFiltersActions(): FiltersStore["actions"] {
    return useFiltersConfig("useFiltersActions").actions;
}
