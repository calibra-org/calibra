"use client";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";

import { keys } from "./keys";
import { DEFAULT_STALE_MS, queryGcMs, shouldRefetchAfterHidden } from "./query-policy";
import { onCartRevisit } from "./router-freshness";
import { SessionSeed, type ShopSeed } from "./session-seed";

export type { ShopSeed } from "./session-seed";

/**
 * The storefront's query client: one per page visit, shared by every client read.
 *
 * - Reads stay fresh for {@link DEFAULT_STALE_MS} (a hook may say longer: the cart, favourites and
 *   session never go stale on their own, cities never at all) and unused entries are kept for
 *   `DEFAULT_GC_MS`, so listings and rails come back intact after a long trip away (in the
 *   browser; a server render's client never schedules a collection timer, see `queryGcMs`).
 * - No refetch on window focus (a storm of reads every time the shopper switches apps); a refetch on
 *   reconnect only for what is already stale. One retry.
 * - Mutations never retry (a write is not idempotent from here) and never re-render the page: they
 *   write their result into the cache.
 */
export function createShopQueryClient(): QueryClient {
    return new QueryClient({
        defaultOptions: {
            queries: {
                staleTime: DEFAULT_STALE_MS,
                gcTime: queryGcMs(typeof window === "undefined"),
                retry: 1,
                refetchOnWindowFocus: false,
                refetchOnReconnect: true,
            },
            mutations: { retry: 0 },
        },
    });
}

/**
 * Re-read the cart when the tab comes back after being hidden for 5+ minutes (the shopper may have
 * changed it in another tab), and when the cart page is revisited from the router cache (its prices
 * and stock are live). One `GET /api/cart`, only while something on the page shows the cart.
 */
function useCartRefetchOnReturn(): void {
    const client = useQueryClient();
    useEffect(() => {
        let hiddenAt: number | null = null;
        const onVisibility = () => {
            if (document.visibilityState === "hidden") {
                hiddenAt = Date.now();
                return;
            }
            if (shouldRefetchAfterHidden(hiddenAt, Date.now())) {
                void client.invalidateQueries({ queryKey: keys.cart(), refetchType: "active" });
            }
            hiddenAt = null;
        };
        document.addEventListener("visibilitychange", onVisibility);
        const offRevisit = onCartRevisit(() => {
            void client.invalidateQueries({ queryKey: keys.cart(), refetchType: "active" });
        });
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            offRevisit();
        };
    }, [client]);
}

function CacheUpkeep() {
    useCartRefetchOnReturn();
    return null;
}

/**
 * TanStack Query for the storefront. The browser never calls the API: queries go through the GET
 * route handlers under `/api/*`, mutations through the server actions in `src/actions/*`. `seed`
 * (the server's cart, favourites and session) is hydrated into the cache once by `SessionSeed`.
 */
export function QueryProvider({ seed, children }: { seed?: ShopSeed; children: ReactNode }) {
    const [client] = useState(createShopQueryClient);
    return (
        <QueryClientProvider client={client}>
            {seed ? <SessionSeed seed={seed} /> : null}
            <CacheUpkeep />
            {children}
        </QueryClientProvider>
    );
}
