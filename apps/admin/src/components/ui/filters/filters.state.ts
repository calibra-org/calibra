"use client";

/**
 * The headless state engine behind `Filters.Root`: a pure reducer over `{ draft, applied }`, the
 * pure rule helpers, and the {@link useFiltersStore} hook that layers apply modes, the
 * controlled/uncontrolled triad, and the change callbacks on top of it.
 *
 * The reducer stays pure — whether an edit also commits to `applied` is decided by the `commit` flag
 * the store hook sets from `applyMode`, so both apply modes share one set of transitions.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";

import { emptyState, type FilterRule, type FilterState, operatorValueArity } from "./filters.model";

/** Whether every edit commits to `applied` immediately, or only an explicit `apply()` does. */
export type ApplyMode = "immediate" | "manual";

/** Why the state changed, carried on the change callbacks. */
export type ChangeReason = "set" | "remove" | "apply" | "reset" | "clear";

/** Detail passed alongside a change: the reason, and the affected field for a single-field edit. */
export interface ChangeDetails {
    reason: ChangeReason;
    field?: string;
}

/** The imperative read-now handle exposed on `Filters.Root`'s `ref`. */
export interface FiltersHandle {
    /** The current draft/applied snapshot and whether they differ. */
    getState(): { draft: FilterState; applied: FilterState; isDirty: boolean };
    /** Commit the draft to applied. */
    apply(): void;
    /** Revert the draft to the applied state. */
    reset(): void;
    /** Clear both draft and applied. */
    clear(): void;
}

/** Structural equality over the JSON-like values `FilterState` holds. */
export function deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
        return a.every((item, index) => deepEqual(item, b[index]));
    }
    if (typeof a === "object" && a !== null && b !== null) {
        const ak = Object.keys(a as object);
        const bk = Object.keys(b as object);
        if (ak.length !== bk.length) return false;
        return ak.every((key) => deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
    }
    return false;
}

/** Whether a rule carries no meaningful value for its operator — an empty scalar or list. */
export function isRuleEmpty(rule: FilterRule): boolean {
    const value = (rule as { value?: unknown }).value;
    switch (operatorValueArity(rule.operator)) {
        case "none":
            return false;
        case "array":
            return !Array.isArray(value) || value.length === 0;
        case "scalar":
            return value === undefined || value === null || value === "";
    }
}

/** Drop the rule for a field. */
export function removeRule(state: FilterState, field: string): FilterState {
    return state.filter((rule) => rule.field !== field);
}

/** Upsert a rule by field — replace in place, or append when the field is new. */
export function upsertRule(state: FilterState, rule: FilterRule): FilterState {
    const index = state.findIndex((existing) => existing.field === rule.field);
    if (index === -1) return [...state, rule];
    const next = state.slice();
    next[index] = rule;
    return next;
}

/** Set a field: upsert its rule, or drop it when empty (a cleared control removes the field). */
export function applyRule(state: FilterState, rule: FilterRule): FilterState {
    return isRuleEmpty(rule) ? removeRule(state, rule.field) : upsertRule(state, rule);
}

/** The reducer's state: the editing `draft` and the committed `applied`. */
export interface FiltersReducerState {
    draft: FilterState;
    applied: FilterState;
}

/** The reducer's actions. `commit` folds the edit into `applied` in the same transition. */
export type FiltersReducerAction =
    | { type: "setField"; rule: FilterRule; commit: boolean }
    | { type: "removeField"; field: string; commit: boolean }
    | { type: "apply" }
    | { type: "reset"; applied?: FilterState }
    | { type: "clear" };

/** The pure state transition — no callbacks, no controlled/uncontrolled awareness. */
export function filtersReducer(state: FiltersReducerState, action: FiltersReducerAction): FiltersReducerState {
    switch (action.type) {
        case "setField": {
            const draft = applyRule(state.draft, action.rule);
            return { draft, applied: action.commit ? draft : state.applied };
        }
        case "removeField": {
            const draft = removeRule(state.draft, action.field);
            return { draft, applied: action.commit ? draft : state.applied };
        }
        case "apply":
            return { ...state, applied: state.draft };
        case "reset":
            return { ...state, draft: action.applied ?? state.applied };
        case "clear":
            return { draft: emptyState(), applied: emptyState() };
    }
}

/** What `Filters.Root` hands down: the live state, the actions, and derived meta. */
export interface FiltersStore {
    state: { draft: FilterState; applied: FilterState; isDirty: boolean };
    actions: {
        setField: (rule: FilterRule) => void;
        removeField: (field: string) => void;
        apply: () => void;
        reset: () => void;
        clear: () => void;
    };
    meta: { applyMode: ApplyMode };
    getSnapshot: () => { draft: FilterState; applied: FilterState; isDirty: boolean };
}

interface UseFiltersStoreOptions {
    value?: FilterState;
    defaultValue?: FilterState;
    onValueChange?: (next: FilterState, details: ChangeDetails) => void;
    onFiltersChange?: (draft: FilterState, details: ChangeDetails) => void;
    onApply?: (applied: FilterState) => void;
    applyMode?: ApplyMode;
}

/**
 * Layers the controlled/uncontrolled triad and the apply mode over {@link filtersReducer}.
 *
 * In `immediate` mode every edit sets `commit`, so `draft` and `applied` move together and a
 * controlled parent sees one `onValueChange` per interaction. In `manual` mode edits only touch the
 * draft until `apply()`.
 */
export function useFiltersStore({
    value,
    defaultValue,
    onValueChange,
    onFiltersChange,
    onApply,
    applyMode = "immediate",
}: UseFiltersStoreOptions): FiltersStore {
    const controlled = value !== undefined;
    const [internal, dispatch] = useReducer(filtersReducer, undefined, () => {
        const seed = value ?? defaultValue ?? emptyState();
        return { draft: seed, applied: seed };
    });

    /** A controlled parent owns `applied`; the draft always comes from the reducer. */
    const applied = controlled ? value : internal.applied;
    const draft = applyMode === "immediate" ? applied : internal.draft;
    const isDirty = !deepEqual(draft, applied);

    /**
     * Callbacks read through a ref so the action identities stay stable across renders — otherwise a
     * parent passing an inline arrow would re-create every action on every render, and with them
     * every memoized control. Written in an effect: the actions only ever fire from event handlers,
     * which run after commit, so an effect-updated ref is never stale where it is read.
     */
    const handlers = useRef({ onValueChange, onFiltersChange, onApply });
    useEffect(() => {
        handlers.current = { onValueChange, onFiltersChange, onApply };
    }, [onValueChange, onFiltersChange, onApply]);

    const commitEdit = applyMode === "immediate";

    const emit = useCallback((next: FilterState, details: ChangeDetails, committed: boolean) => {
        handlers.current.onFiltersChange?.(next, details);
        if (committed) handlers.current.onValueChange?.(next, details);
    }, []);

    const setField = useCallback(
        (rule: FilterRule) => {
            const next = applyRule(draft, rule);
            dispatch({ type: "setField", rule, commit: commitEdit });
            emit(next, { reason: "set", field: rule.field }, commitEdit);
        },
        [draft, commitEdit, emit],
    );

    const removeField = useCallback(
        (field: string) => {
            const next = removeRule(draft, field);
            dispatch({ type: "removeField", field, commit: commitEdit });
            emit(next, { reason: "remove", field }, commitEdit);
        },
        [draft, commitEdit, emit],
    );

    const apply = useCallback(() => {
        dispatch({ type: "apply" });
        handlers.current.onApply?.(draft);
        emit(draft, { reason: "apply" }, true);
    }, [draft, emit]);

    const reset = useCallback(() => {
        dispatch({ type: "reset", applied });
        handlers.current.onFiltersChange?.(applied, { reason: "reset" });
    }, [applied]);

    const clear = useCallback(() => {
        const next = emptyState();
        dispatch({ type: "clear" });
        emit(next, { reason: "clear" }, true);
    }, [emit]);

    const state = useMemo(() => ({ draft, applied, isDirty }), [draft, applied, isDirty]);
    const actions = useMemo(() => ({ setField, removeField, apply, reset, clear }), [setField, removeField, apply, reset, clear]);
    const meta = useMemo(() => ({ applyMode }), [applyMode]);

    /** Read-now snapshot for the imperative handle — never stale behind a render. */
    const latest = useRef(state);
    useEffect(() => {
        latest.current = state;
    }, [state]);
    const getSnapshot = useCallback(() => latest.current, []);

    return { state, actions, meta, getSnapshot };
}
