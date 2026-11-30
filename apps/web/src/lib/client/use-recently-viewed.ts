"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";

import {
    RECENT_STORAGE_KEY,
    orderByIds,
    parseRecent,
    pushRecent,
    readRecent,
    recentIds,
    writeRecent,
} from "#/lib/recently-viewed";

import type { CardProduct } from "./card-product";
import { keys } from "./keys";

/**
 * Record one product-page view per visit: on the API for a signed-in shopper (`POST
 * /api/recently-viewed`, a plain request that never queues behind or ahead of server actions), in
 * this browser for a guest (merged into the account on sign-in). Best effort, never throws.
 */
export function useRecordView(productId: number, signedIn: boolean): void {
    useEffect(() => {
        if (signedIn) {
            void fetch("/api/recently-viewed", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ product_id: productId }),
                keepalive: true,
            }).catch(() => undefined);
            return;
        }
        writeRecent(pushRecent(readRecent(), productId, new Date()));
    }, [productId, signedIn]);
}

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
        queryFn: async ({ signal }) => {
            const params = new URLSearchParams({ ids: ids.join(","), locale });
            const res = await fetch(`/api/products?${params.toString()}`, { signal });
            if (!res.ok) throw new Error(`recently viewed ${res.status}`);
            return ((await res.json()) as { data: CardProduct[] }).data;
        },
        enabled: ids.length > 0,
        staleTime: 5 * 60_000,
    });

    if (initial !== null) return initial.filter((p) => p.id !== excludeId);
    return orderByIds(guest.data ?? [], ids);
}
