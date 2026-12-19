"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { updateProfileFields } from "#/actions/account-area";

import { keys } from "./keys";
import type { ShopSession } from "./session";
import { useHydrated } from "./use-hydrated";

/**
 * The current shopper, from the layout's `getMe()` (seeded into the cache). Never fetched from the
 * browser: sign-in and sign-out run through server actions that refresh the router, which re-seeds
 * this value. `null` means a guest. While hydrating it always answers a guest (`known: false`): the
 * cached page was rendered for nobody, and the seed may already be in the browser's cache, so
 * reading it then would mismatch the server's HTML (the header's sign-in link, the comments' prompt).
 */
export function useSession(): { session: ShopSession | null; signedIn: boolean; known: boolean } {
    const hydrated = useHydrated();
    const { data } = useQuery<ShopSession | null>({
        queryKey: keys.session(),
        queryFn: () => null,
        enabled: false,
        staleTime: Number.POSITIVE_INFINITY,
    });
    const session = hydrated ? (data ?? null) : null;
    return { session, signedIn: session !== null, known: hydrated && data !== undefined };
}

/**
 * Saves the signed-in shopper's name to their profile (`PATCH /account/profile`, the same account
 * every page reads) and updates the cached session, so every badge, menu and form shows it at once.
 * An empty last name is left as it is (the API takes no blank part).
 */
export function useSaveProfileName(): (
    firstName: string,
    lastName: string,
) => Promise<{ ok: true } | { ok: false; error: string }> {
    const client = useQueryClient();
    return async (firstName, lastName) => {
        const first = firstName.trim();
        const last = lastName.trim();
        const result = await updateProfileFields(last ? { firstName: first, lastName: last } : { firstName: first });
        if (!result.ok) return { ok: false, error: result.error };
        const profileFirst = result.data.first_name.trim();
        const profileLast = result.data.last_name.trim();
        client.setQueryData<ShopSession | null>(keys.session(), (previous) =>
            previous
                ? {
                      ...previous,
                      firstName: profileFirst,
                      lastName: profileLast,
                      name: [profileFirst, profileLast].filter(Boolean).join(" ") || null,
                  }
                : previous,
        );
        return { ok: true };
    };
}
