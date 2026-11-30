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

import { bffUrl, fetchBff } from "./bff";
import type { CardProduct } from "./card-product";
import { keys } from "./keys";
import { useSession } from "./use-session";

/**
 * Record one product-page view per visit: on the API for a signed-in shopper (`POST
 * /api/recently-viewed`, a plain request that never queues behind or ahead of server actions), in
 * this browser for a guest (merged into the account on sign-in). Best effort, never throws.
 */
export function useRecordView(productId: number, signedIn: boolean, known = true): void {
    useEffect(() => {
        if (!known) return;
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
    }, [productId, signedIn, known]);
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
 * The shopper's recently viewed products as card data. `initial` decides where they come from:
 *
 * - an array: a signed-in shopper's server list, rendered with the page (`GET /account/recently-viewed`);
 * - `null`: a guest; the list kept in this browser, whose cards load after hydration (cached per
 *   visit, in the browser's newest-first order);
 * - `undefined`: not rendered by the server (a cached page shell): a signed-in shopper's list is
 *   read through `GET /api/recently-viewed` (one read shared by every rail on the page), a guest's
 *   from this browser as above.
 *
 * `excludeId` leaves out the product being viewed. Empty while unknown — never a placeholder.
 */
export function useRecentlyViewed(
    initial: readonly CardProduct[] | null | undefined,
    excludeId: number | null = null,
): CardProduct[] {
    const locale = useLocale();
    const { signedIn, known } = useSession();
    const fromAccount = initial === undefined && signedIn;
    /** Without a server list, wait until the session hole says "guest" before reading this browser's list. */
    const fromBrowser = initial === null || (initial === undefined && known && !signedIn);
    const raw = useSyncExternalStore(subscribe, storedList, () => null);
    const ids = fromBrowser ? recentIds(parseRecent(raw), excludeId) : [];

    const guest = useQuery<CardProduct[]>({
        queryKey: keys.recentlyViewed(ids, locale),
        queryFn: ({ signal }) => fetchBff<CardProduct[]>(bffUrl("/api/products", locale, { ids: ids.join(",") }), signal),
        enabled: ids.length > 0,
        staleTime: 5 * 60_000,
    });

    const account = useQuery<CardProduct[] | null>({
        queryKey: keys.accountRecentlyViewed(locale),
        queryFn: ({ signal }) => fetchBff<CardProduct[] | null>(bffUrl("/api/recently-viewed", locale), signal),
        enabled: fromAccount,
    });

    if (Array.isArray(initial)) return initial.filter((p) => p.id !== excludeId);
    if (fromAccount) return (account.data ?? []).filter((p) => p.id !== excludeId);
    return orderByIds(guest.data ?? [], ids);
}
