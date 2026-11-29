"use client";

import { useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";

import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";

export interface SortableOrderOptions<T, TId extends string | number> {
    /** Rows in the order the server last confirmed. */
    items: readonly T[];
    getId: (item: T) => TId;
    /**
     * Writes the settled order — usually a reorder mutation's `mutateAsync`. It should update the
     * query cache on success (and restore it on failure) so `items` follows the server.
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
    /** True between the last drop and the end of the write. Lists disable dragging while saving. */
    isBusy: boolean;
    isSaving: boolean;
}

function sameIds<TId>(a: readonly TId[], b: readonly TId[]): boolean {
    return a.length === b.length && a.every((id, index) => id === b[index]);
}

/**
 * Settle-then-persist for drag-and-drop lists (see root `AGENTS.md`). A drop reorders the rows at
 * once; the write fires {@link SortableOrderOptions.delayMs} after the last drop, so a burst of
 * drags collapses into one request, and dragging a row back to where it was writes nothing. A
 * failed write toasts and rolls the rows back to the server order.
 */
export function useSortableOrder<T, TId extends string | number>({
    items,
    getId,
    persist,
    delayMs = 800,
}: SortableOrderOptions<T, TId>): SortableOrderReturn<T, TId> {
    const t = useTranslations("Sortable");
    const committedKey = items.map((item) => String(getId(item))).join(",");
    /** Keyed on the id signature so a refetch with the same order keeps the reference stable. */
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `committedKey` is the identity of `items` for this purpose
    const committedIds = useMemo(() => items.map(getId), [committedKey]);

    const mutate = useCallback(
        async (ids: TId[]) => {
            try {
                await persist(ids);
            } catch (error) {
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });
                throw error;
            }
        },
        [persist, t],
    );

    const { pending, isDebouncing, isSaving, setPending } = useSettleMutation<TId[], void>({
        committedValue: committedIds,
        equals: sameIds,
        mutate,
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
