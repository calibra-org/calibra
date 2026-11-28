"use client";

/**
 * The facet binding. `Filters.Facet` names a field and publishes it here; every control inside calls
 * {@link useFacet} to read that field's draft rule and the commit/clear setters.
 *
 * There is no schema — a control declares its own operator (a `CheckboxOptions` commits `in`, a
 * `Boolean` commits `isTrue`) — so the binding is just the field id plus the store setters. Controls
 * never take their value as a prop; they compose through this context.
 */
import { createContext, use } from "react";

import { useFiltersConfig, useFiltersState } from "../filters.context";
import { type FilterRule, type FilterState, type Operator, operatorValueArity } from "../filters.model";

/** What `Filters.Facet` provides: the bound field and the per-facet search query. */
export interface FacetContextValue {
    facet: string;
    /** The live in-facet search query (`Filters.Search` writes it; option lists filter on it). */
    query: string;
    setQuery: (query: string) => void;
}

const FacetContext = createContext<FacetContextValue | null>(null);

export const FacetProvider = FacetContext.Provider;

/** The bound field, throwing a named error when a control renders outside `Filters.Facet`. */
export function useFacetContext(part: string): FacetContextValue {
    const context = use(FacetContext);
    if (context === null) throw new Error(`Filters.${part} must be rendered inside <Filters.Facet>.`);
    return context;
}

/** Build a rule: a unary operator carries no value, everything else carries the given one. */
function buildRule(facet: string, operator: Operator, value: unknown): FilterRule {
    if (operatorValueArity(operator) === "none") return { field: facet, operator } as FilterRule;
    return { field: facet, operator, value } as FilterRule;
}

/** Everything a facet control needs: the bound field, its draft rule, and the setters. */
export interface FacetApi {
    facet: string;
    /** The current draft rule for the field, if any. */
    rule: FilterRule | undefined;
    /** The committed state, for controls that reflect what is actually live. */
    applied: FilterState;
    /** Commit a rule with an explicit operator and value — the control chooses the operator. */
    commit: (operator: Operator, value: unknown) => void;
    /** Remove the field's rule (the "any" / cleared state). */
    clear: () => void;
}

/** Read the bound field and derive its draft rule + setters. */
export function useFacet(): FacetApi {
    const { facet } = useFacetContext("Facet");
    const { draft, applied } = useFiltersState("Facet");
    const { actions } = useFiltersConfig("Facet");

    return {
        facet,
        rule: draft.find((entry) => entry.field === facet),
        applied,
        commit: (operator, value) => actions.setField(buildRule(facet, operator, value)),
        clear: () => actions.removeField(facet),
    };
}

/** Read the enclosing facet's search query (`Filters.Search` and the option lists share it). */
export function useFacetSearch(): { query: string; setQuery: (query: string) => void } {
    const { query, setQuery } = useFacetContext("Search");
    return { query, setQuery };
}

/** Normalize for accent/case-insensitive substring search. */
export function normalizeForSearch(text: string): string {
    return text
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase();
}
