"use client";

import { useMemo } from "react";

import { useSettleMutation } from "#/lib/queries/use-settle-mutation";

export interface SortableOrderOptions<T, TId extends string | number> {
    /** Rows in the order the server last confirmed. */
    items: readonly T[];
    getId: (item: T) => TId;
    /**
     * Writes the settled order — a reorder mutation's `mutateAsync`. It should update the query
     * cache on success and restore it on failure, so `items` follows the server. Failures toast
     * through the global mutation handler (`QueryProvider`).
     */
    persist: (ids: TId[]) => Promise<unknown>;
    /** Quiet window after the last drop before the write fires. Default 800ms. */
    delayMs?: number;
}

export interface SortableOrderReturn<T, TId extends string | number> {
    /** Rows in the order the operator sees — optimistic while a drop settles or saves. */
    ordered: T[];
    /** Applies a new order from a drop; restarts the settle timer. */
    reorder: (ids: TId[]) => void;
    /** True between the last drop and the end of the write. */
    isBusy: boolean;
    /** True while the write is in flight; lists disable dragging meanwhile. */
    isSaving: boolean;
}

function sameIds<TId>(a: readonly TId[], b: readonly TId[]): boolean {
    return a.length === b.length && a.every((id, index) => id === b[index]);
}

/**
 * Settle-then-persist for drag-and-drop lists — the console's mirror of the admin hook. A drop
 * reorders the rows at once; the write fires {@link SortableOrderOptions.delayMs} after the last
 * drop, so a burst of drags collapses into one request and dragging a row back where it was writes
 * nothing. A failed write rolls the rows back to the server order.
 */
export function useSortableOrder<T, TId extends string | number>({
    items,
    getId,
    persist,
    delayMs = 800,
}: SortableOrderOptions<T, TId>): SortableOrderReturn<T, TId> {
    const committedKey = items.map((item) => String(getId(item))).join(",");
    /** Keyed on the id signature so a refetch with the same order keeps the reference stable. */
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `committedKey` is the identity of `items` for this purpose
    const committedIds = useMemo(() => items.map(getId), [committedKey]);

    const { pending, isDebouncing, isSaving, setPending } = useSettleMutation<TId[], unknown>({
        committedValue: committedIds,
        equals: sameIds,
        mutate: persist,
        delayMs,
    });

    const ordered = useMemo(() => {
        const byId = new Map(items.map((item) => [getId(item), item]));
        const seen = new Set<TId>();
        const result: T[] = [];
        for (const id of pending) {
            const item = byId.get(id);
            if (item === undefined) continue;
            seen.add(id);
            result.push(item);
        }
        /** Rows that appeared since the drop (a create) keep their server position at the end. */
        for (const item of items) if (!seen.has(getId(item))) result.push(item);
        return result;
    }, [items, getId, pending]);

    return { ordered, reorder: setPending, isBusy: isDebouncing || isSaving, isSaving };
}
