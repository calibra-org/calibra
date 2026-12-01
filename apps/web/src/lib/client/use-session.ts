"use client";

import { useQuery } from "@tanstack/react-query";

import { keys } from "./keys";
import type { ShopSession } from "./session";

/**
 * The current shopper, from the layout's `getMe()` (seeded into the cache). Never fetched from the
 * browser: sign-in and sign-out run through server actions that refresh the router, which re-seeds
 * this value. `null` means a guest.
 */
export function useSession(): { session: ShopSession | null; signedIn: boolean; known: boolean } {
    const { data } = useQuery<ShopSession | null>({
        queryKey: keys.session(),
        queryFn: () => null,
        enabled: false,
        staleTime: Number.POSITIVE_INFINITY,
    });
    const session = data ?? null;
    return { session, signedIn: session !== null, known: data !== undefined };
}
