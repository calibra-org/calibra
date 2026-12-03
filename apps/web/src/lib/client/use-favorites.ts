"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { rememberPendingFavorite, setFavorite } from "#/actions/lists";
import type { ActionFailure } from "#/actions/result";
import { usePathname, useRouter } from "#/lib/i18n/navigation";
import { favoriteIntent } from "#/lib/product-alerts";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

import { keys } from "./keys";

/** How long a heart waits for the shopper to stop tapping before it saves the final state. */
export const FAVORITE_SETTLE_MS = 800;

/**
 * The default list's product ids (`null` for a guest), seeded from the layout's `getFavoriteIds()`.
 * Every heart on the page reads it, so tapping one updates the others once the change is saved.
 */
export function useFavoriteIds(): { ids: ReadonlySet<number>; signedIn: boolean } {
    const { data } = useQuery<number[] | null>({
        queryKey: keys.favorites(),
        queryFn: () => null,
        enabled: false,
        staleTime: Number.POSITIVE_INFINITY,
    });
    return { ids: new Set(data ?? []), signedIn: data !== null && data !== undefined };
}

/** What a settled heart change reports back (for a toast). */
export type FavoriteOutcome = { ok: true; on: boolean } | ActionFailure;

/**
 * One product's heart. Settle-then-persist (see root AGENTS.md): `toggle()` flips `on` at once, and
 * only when the shopper stops tapping for {@link FAVORITE_SETTLE_MS} does one `setFavorite` go out —
 * none when they ended where they started. A failure snaps the heart back. A guest's tap is
 * remembered (`rememberPendingFavorite`) and the shopper is sent to sign in; the heart is applied
 * right after. `onSettled` receives each saved outcome (show a toast from it).
 */
export function useFavorite(productId: number, onSettled?: (outcome: FavoriteOutcome) => void) {
    const client = useQueryClient();
    const run = useActionRunner();
    const router = useRouter();
    const pathname = usePathname();
    const { ids, signedIn } = useFavoriteIds();
    const committed = ids.has(productId);
    const [pending, setPending] = useState<boolean | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const settled = useRef(onSettled);
    useEffect(() => {
        settled.current = onSettled;
    }, [onSettled]);

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    const persist = useCallback(
        async (desired: boolean) => {
            timer.current = null;
            const intent = favoriteIntent(committed, desired);
            if (intent === null) {
                setPending(null);
                return;
            }
            const result = await run(() => setFavorite(productId, intent === "add"));
            if (result.ok) {
                client.setQueryData<number[] | null>(keys.favorites(), (current) => {
                    const next = new Set(current ?? []);
                    if (result.data.on) next.add(productId);
                    else next.delete(productId);
                    return [...next];
                });
                settled.current?.({ ok: true, on: result.data.on });
            } else {
                settled.current?.(result);
            }
            setPending(null);
        },
        [client, committed, productId, run],
    );

    const toggle = useCallback(async () => {
        if (!signedIn) {
            await rememberPendingFavorite(productId);
            router.push(routes.login.generate(undefined, { next: pathname }));
            return;
        }
        const desired = !(pending ?? committed);
        setPending(desired);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void persist(desired), FAVORITE_SETTLE_MS);
    }, [committed, pathname, pending, persist, productId, router, signedIn]);

    return { on: pending ?? committed, toggle, signedIn };
}
