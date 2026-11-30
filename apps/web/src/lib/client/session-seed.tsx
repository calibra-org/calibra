"use client";

import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { Cart } from "#/lib/data";

import { keys } from "./keys";
import { changedSeedParts, type SeedPart, type SeedPrints, seedPrints } from "./query-policy";
import type { ShopSession } from "./session";

/** What the server already knows at render time: the shopper's cart, favourites and session. */
export interface ShopSeed {
    cart: Cart | null;
    /** The default list's product ids, or `null` for a guest. */
    favorites: number[] | null;
    session: ShopSession | null;
}

function write(client: QueryClient, seed: ShopSeed, parts: readonly SeedPart[]): void {
    for (const part of parts) {
        if (part === "cart") client.setQueryData(keys.cart(), seed.cart);
        else if (part === "favorites") client.setQueryData(keys.favorites(), seed.favorites);
        else client.setQueryData(keys.session(), seed.session);
    }
}

/**
 * Hydrates the shared query cache with the server's cart, favourites and session ONCE, so the
 * header badge, the bottom nav, every heart and the account menu read them from the cache instead of
 * from props, and nothing is fetched on load. Rendered once, near the top of the template's tree.
 *
 * The first seed is written during render (like TanStack's `HydrationBoundary`, so the server HTML
 * and the first client render already show it). Later seeds come only from a server re-render (a
 * `router.refresh()`, or a server action that set a cookie, e.g. sign-in); each writes just the
 * parts whose server value changed since the previous seed (`changedSeedParts`), after the render.
 * Mutations keep writing their own results in between; a repeated seed never rolls them back.
 *
 * In the cached-shell phase this becomes a `<Suspense>` hole of its own, which is what lets the
 * root layout stop reading cookies.
 */
export function SessionSeed({ seed }: { seed: ShopSeed }) {
    const client = useQueryClient();
    const [first] = useState(() => {
        const prints = seedPrints(seed);
        write(client, seed, changedSeedParts(null, prints));
        return prints;
    });
    const applied = useRef<SeedPrints>(first);
    useEffect(() => {
        const prints = seedPrints(seed);
        const parts = changedSeedParts(applied.current, prints);
        if (parts.length === 0) return;
        write(client, seed, parts);
        applied.current = prints;
    }, [client, seed]);
    return null;
}
