"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { type QueryClient, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
    type PickerFilters,
    type PickerProduct,
    type PickerVariation,
    PICKER_PAGE_SIZE,
    pickerQuery,
    toPickerProduct,
    toPickerVariation,
} from "#/lib/products/product-picker";
import { useInfiniteListQuery } from "#/lib/queries/infinite-list-query";
import type { Paginated } from "#/lib/types";

import { apiGet } from "./api-client";

type Schemas = AdminSchemas["schemas"];

interface PickerEnvelope {
    data: Schemas["AdminPickerProduct"][];
    meta: { page: number; limit: number; total: number; lastPage: number; mode: "search" | "suggest" | "ids"; fuzzy: boolean };
}

/** Wait after the last keystroke before searching; short, because the request itself is cancelled when superseded. */
export const PICKER_DEBOUNCE_MS = 150;

const ROW_STALE_MS = 60_000;

/** One product row in the cache, shared by every picker on the page (searches seed it, ids read it). */
export function pickerRowKey(locale: string, id: number) {
    return ["admin", "products", "picker", "row", locale, id] as const;
}

function seedRows(queryClient: QueryClient, locale: string, rows: readonly PickerProduct[]) {
    for (const row of rows) queryClient.setQueryData(pickerRowKey(locale, row.id), row, { updatedAt: Date.now() });
}

/** `value`, but only once it has stopped changing for `delay` ms (immediately when it is cleared). */
export function useDebouncedValue<T>(value: T, delay: number, immediate?: (value: T) => boolean): T {
    const [settled, setSettled] = useState(value);
    const now = immediate?.(value) ?? false;
    useEffect(() => {
        if (now) return;
        const timer = setTimeout(() => setSettled(value), delay);
        return () => clearTimeout(timer);
    }, [value, delay, now]);
    return now ? value : settled;
}

const isBlank = (value: string) => value.trim() === "";

/**
 * The picker's list: suggestions for an empty query, else the ranked search, one page at a time
 * (`fetchNextPage` appends). The query is debounced; every superseded request is aborted (the
 * query function consumes TanStack's `signal`), each query + filter set is cached, and while a new
 * one loads the previous rows stay (`isPlaceholderData`), so the list swaps in place.
 */
export function useProductPickerSearch(query: string, filters: PickerFilters, enabled: boolean) {
    const locale = useLocale();
    const queryClient = useQueryClient();
    const settledQuery = useDebouncedValue(query.trim(), PICKER_DEBOUNCE_MS, isBlank);

    const fetchPage = useCallback(
        async ({ page, signal }: { page: number; limit: number; signal: AbortSignal }): Promise<Paginated<PickerProduct>> => {
            const res = await apiGet<PickerEnvelope>("products/picker", {
                locale,
                signal,
                query: pickerQuery(settledQuery, filters, page),
            });
            const rows = res.data.map(toPickerProduct);
            seedRows(queryClient, locale, rows);
            return { data: rows, meta: res.meta };
        },
        [locale, settledQuery, filters, queryClient],
    );

    const list = useInfiniteListQuery<PickerProduct>({
        queryKey: ["admin", "products", "picker", "search", { locale, q: settledQuery, filters }],
        pageSize: PICKER_PAGE_SIZE,
        fetchPage,
        getId: getRowId,
        staleTime: 30_000,
        enabled,
    });

    /** The envelope's extras ride along on the cached first page. */
    const first = list.data?.pages[0]?.meta as Partial<PickerEnvelope["meta"]> | undefined;
    return {
        ...list,
        /** The query the rows on screen answer (the typed one may be ahead of it). */
        settledQuery,
        /** Typed but not answered yet: the debounce window or the request. */
        isSearching: query.trim() !== settledQuery || list.isFetching,
        fuzzy: first?.fuzzy === true,
        mode: settledQuery === "" ? "suggest" : "search",
    };
}

const getRowId = (row: PickerProduct) => row.id;

/**
 * Collects the ids asked for in one tick into one `?ids=` request (at most 100 a request), so a
 * saved selection of 30 products is one round trip, whoever asks.
 */
function createRowLoader(locale: string) {
    let pending = new Map<number, Array<{ resolve: (row: PickerProduct | null) => void; reject: (error: unknown) => void }>>();
    let scheduled = false;
    const flush = async () => {
        scheduled = false;
        const batch = pending;
        pending = new Map();
        const ids = [...batch.keys()];
        for (let start = 0; start < ids.length; start += 100) {
            const chunk = ids.slice(start, start + 100);
            try {
                const res = await apiGet<PickerEnvelope>("products/picker", { locale, query: { ids: chunk.join(",") } });
                const byId = new Map(res.data.map((row) => [Number(row.id), toPickerProduct(row)]));
                for (const id of chunk) for (const waiter of batch.get(id) ?? []) waiter.resolve(byId.get(id) ?? null);
            } catch (error) {
                for (const id of chunk) for (const waiter of batch.get(id) ?? []) waiter.reject(error);
            }
        }
    };
    return (id: number) =>
        new Promise<PickerProduct | null>((resolve, reject) => {
            const waiters = pending.get(id) ?? [];
            waiters.push({ resolve, reject });
            pending.set(id, waiters);
            if (!scheduled) {
                scheduled = true;
                setTimeout(() => void flush(), 0);
            }
        });
}

const loaders = new Map<string, (id: number) => Promise<PickerProduct | null>>();
function rowLoader(locale: string) {
    let loader = loaders.get(locale);
    if (loader === undefined) {
        loader = createRowLoader(locale);
        loaders.set(locale, loader);
    }
    return loader;
}

export type PickerRowState =
    | { id: number; status: "ready"; row: PickerProduct }
    | { id: number; status: "loading" }
    | { id: number; status: "missing" };

/**
 * The rows behind a selection of ids, in that order. Rows a search already returned (or a pick
 * seeded) render at once; the rest load in one batched request. `missing` is a deleted product.
 */
export function useProductPickerRows(ids: readonly number[]): PickerRowState[] {
    const locale = useLocale();
    const load = rowLoader(locale);
    const results = useQueries({
        queries: ids.map((id) => ({
            queryKey: pickerRowKey(locale, id),
            queryFn: () => load(id),
            staleTime: ROW_STALE_MS,
        })),
    });
    return useMemo(
        () =>
            ids.map((id, index): PickerRowState => {
                const result = results[index];
                const row = result?.data;
                if (row) return { id, status: "ready", row };
                if (row === null || result?.isError) return { id, status: "missing" };
                return { id, status: "loading" };
            }),
        [ids, results],
    );
}

/** Puts rows the host already holds (a pick) into the shared cache, so their selection renders at once. */
export function useSeedPickerRows() {
    const locale = useLocale();
    const queryClient = useQueryClient();
    return useCallback((rows: readonly PickerProduct[]) => seedRows(queryClient, locale, rows), [queryClient, locale]);
}

/** A product's versions for the picker's second step (order lines). */
export function useProductPickerVariations(productId: number | null) {
    const locale = useLocale();
    return useQuery<PickerVariation[]>({
        queryKey: ["admin", "products", "picker", "variations", locale, productId],
        enabled: productId !== null,
        staleTime: 30_000,
        queryFn: async ({ signal }) => {
            const res = await apiGet<{ data: Schemas["AdminPickerVariation"][] }>(`products/${productId}/picker-variations`, {
                locale,
                signal,
            });
            return res.data.map(toPickerVariation);
        },
    });
}
