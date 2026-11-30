"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { Cart } from "#/lib/data";

import { keys } from "./keys";
import type { ShopSession } from "./session";

/** What the server already knows at render time; seeds the client cache so nothing refetches on load. */
export interface ShopSeed {
    cart: Cart | null;
    /** The default list's product ids, or `null` for a guest. */
    favorites: number[] | null;
    session: ShopSession | null;
}

/**
 * The storefront's query client. Reads are cheap and the server pushes fresh data on every
 * mutation (`refresh()` in the actions re-renders the layout, which re-seeds the cache), so queries
 * stay fresh for 30s, retry once, and never refetch just because the tab regained focus.
 */
export function createShopQueryClient(): QueryClient {
    return new QueryClient({
        defaultOptions: {
            queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
            mutations: { retry: 0 },
        },
    });
}

function seedCache(client: QueryClient, seed: ShopSeed): void {
    client.setQueryData(keys.cart(), seed.cart);
    client.setQueryData(keys.favorites(), seed.favorites);
    client.setQueryData(keys.session(), seed.session);
}

/**
 * TanStack Query for the storefront, seeded from the layout's server data (cart, favourites,
 * session). The browser still never calls the API: queries go through BFF route handlers under
 * `/api/*`, mutations through the server actions in `src/actions/*`.
 *
 * The root layout re-renders on every `router.refresh()` (each action calls it), so a new `seed`
 * means newer server truth; it is written over the cache after the render that received it.
 */
export function QueryProvider({ seed, children }: { seed: ShopSeed; children: ReactNode }) {
    const [client] = useState(() => {
        const created = createShopQueryClient();
        seedCache(created, seed);
        return created;
    });
    const first = useRef(true);
    useEffect(() => {
        if (first.current) {
            first.current = false;
            return;
        }
        seedCache(client, seed);
    }, [client, seed]);
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
