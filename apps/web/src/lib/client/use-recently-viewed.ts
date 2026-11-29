"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useEffect } from "react";

import { loadProductsByIds, recordView } from "#/actions/recently-viewed";
import { pushRecent, readRecent, recentIds, writeRecent } from "#/lib/recently-viewed";

import { type CardProduct, toCardProduct } from "./card-product";
import { keys } from "./keys";

/**
 * Record one product-page view per visit: on the API for a signed-in shopper, in this browser for a
 * guest (merged into the account on sign-in). Best effort, never throws.
 */
export function useRecordView(productId: number, signedIn: boolean): void {
    useEffect(() => {
        if (signedIn) {
            void recordView(productId).catch(() => undefined);
            return;
        }
        writeRecent(pushRecent(readRecent(), productId, new Date()));
    }, [productId, signedIn]);
}

/**
 * The shopper's recently viewed products as cards, newest first, without `excludeId`. A signed-in
 * shopper's list comes from the server render (`initial`); a guest's lives in this browser and is
 * read from storage and loaded on the client through `loadProductsByIds`. Empty while loading.
 */
export function useRecentlyViewed({
    initial,
    excludeId = null,
}: {
    /** The server-loaded list for a signed-in shopper; `null` for a guest. */
    initial: CardProduct[] | null;
    excludeId?: number | null;
}): CardProduct[] {
    const locale = useLocale();
    const { data } = useQuery({
        queryKey: keys.recentlyViewed(excludeId, locale),
        queryFn: async () => {
            const ids = recentIds(readRecent(), excludeId);
            if (ids.length === 0) return [];
            const byId = new Map((await loadProductsByIds(ids)).map((product) => [product.id, toCardProduct(product)]));
            return ids.map((id) => byId.get(id)).filter((product): product is CardProduct => product !== undefined);
        },
        enabled: initial === null,
        staleTime: 60_000,
    });
    if (initial !== null) return initial.filter((product) => product.id !== excludeId);
    return data ?? [];
}
