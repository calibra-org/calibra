"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useSyncExternalStore } from "react";

import { loadProductsByIds } from "#/actions/recently-viewed";
import { RECENT_STORAGE_KEY, orderByIds, parseRecent, recentIds } from "#/lib/recently-viewed";

import { type CardProduct, toCardProduct } from "./card-product";
import { keys } from "./keys";

/** Re-read the guest list when another tab changes it. */
function subscribe(onChange: () => void): () => void {
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
}

/** The raw stored list (a string, so the snapshot is stable between reads); `null` when unavailable. */
function storedList(): string | null {
    try {
        return window.localStorage.getItem(RECENT_STORAGE_KEY);
    } catch {
        return null;
    }
}

/**
 * The shopper's recently viewed products as card data. Signed-in shoppers pass their server list
 * (`initial`, from `GET /account/recently-viewed`); guests pass `null` and get the list kept in this
 * browser, whose cards load after hydration (cached per visit, in the browser's newest-first order).
 * `excludeId` leaves out the product being viewed. Empty while unknown — never a placeholder.
 */
export function useRecentlyViewed(initial: readonly CardProduct[] | null, excludeId: number | null = null): CardProduct[] {
    const locale = useLocale();
    const raw = useSyncExternalStore(subscribe, storedList, () => null);
    const ids = initial === null ? recentIds(parseRecent(raw), excludeId) : [];

    const guest = useQuery<CardProduct[]>({
        queryKey: keys.recentlyViewed(ids, locale),
        queryFn: async () => (await loadProductsByIds(ids)).map(toCardProduct),
        enabled: ids.length > 0,
        staleTime: 5 * 60_000,
    });

    if (initial !== null) return initial.filter((p) => p.id !== excludeId);
    return orderByIds(guest.data ?? [], ids);
}
