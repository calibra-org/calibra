"use client";

import { type ReactNode, useCallback, useMemo } from "react";

import { type ComboboxOption, MultiCombobox } from "#/components/ui/combobox";

export type { ComboboxOption as EntityOption };

export interface EntityPickerProps {
    /** Selected entity ids, displayed as chips. */
    selectedIds: number[];
    onSelectionChange: (next: number[]) => void;
    /** Optional add hook — fires with the full option when one is selected, for rich row rendering. */
    onAdd?: (option: ComboboxOption) => void;
    /** Optional remove hook — fires with the id when one is deselected. */
    onRemove?: (id: number) => void;
    /** Async loader — called with the user's typed query (debounced). */
    onSearch: (query: string) => Promise<ComboboxOption[]>;
    /** Resolver for selected ids → chip metadata. Falls back to `#${id}` when not provided. */
    onResolve?: (ids: number[]) => Promise<ComboboxOption[]>;
    /** Trigger button label when nothing is selected. */
    placeholder: string;
    /** Translation tokens — kept on the prop surface so a single picker can render in either locale. */
    labels: {
        search: string;
        empty: string;
        loading: string;
        clearAll: string;
        remove: string;
    };
    /** Disabled mode renders chips read-only without the trigger button. */
    disabled?: boolean;
    /** Optional render override for each chip. */
    renderChip?: (option: ComboboxOption) => ReactNode;
    /** Suppress the default chip strip; caller renders its own selection display. */
    hideChips?: boolean;
}

/**
 * Thin wrapper around the shared {@link MultiCombobox} primitive that keeps the older
 * `EntityPicker` API surface for product / category / brand pickers (they pre-date the
 * promotion to a `ui/` primitive). New consumers should reach for `MultiCombobox` directly —
 * see `components/ui/combobox.tsx`.
 */
export function EntityPicker({
    selectedIds,
    onSelectionChange,
    onAdd,
    onRemove,
    onSearch,
    onResolve,
    placeholder,
    labels,
    disabled = false,
    renderChip,
    hideChips,
}: EntityPickerProps) {
    /**
     * The legacy `renderChip` signature didn't pass the `remove` callback through. Bridge it
     * by remembering the current `selectedIds` closure and re-deriving the toggle inside.
     */
    const wrappedRenderChip = useCallback((opt: ComboboxOption, _remove: () => void) => renderChip?.(opt) ?? null, [renderChip]);
    /**
     * Stable across renders: `MultiCombobox` re-runs (and cancels) its chip-label lookup whenever
     * `onResolve` changes identity, and it never retries an id it already asked for, so a fresh
     * wrapper per render left a busy parent's chips stuck on `#id`.
     */
    const resolveIds = useMemo(
        () => (onResolve === undefined ? undefined : (ids: (number | string)[]) => onResolve(ids.map((id) => Number(id)))),
        [onResolve],
    );

    return (
        <MultiCombobox
            selectedIds={selectedIds}
            onSelectionChange={(next) => onSelectionChange(next.map((id) => Number(id)))}
            onAdd={onAdd}
            onRemove={onRemove === undefined ? undefined : (id) => onRemove(Number(id))}
            onSearch={onSearch}
            onResolve={resolveIds}
            labels={{
                placeholder,
                search: labels.search,
                empty: labels.empty,
                remove: labels.remove,
                clearAll: labels.clearAll,
            }}
            disabled={disabled}
            renderChip={renderChip !== undefined ? wrappedRenderChip : undefined}
            hideChips={hideChips}
        />
    );
}
