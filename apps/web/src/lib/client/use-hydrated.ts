"use client";

import { useSyncExternalStore } from "react";

const noSubscription = () => () => undefined;

/**
 * `false` on the server and while hydrating, `true` for every render after. Personal state (the
 * session, the cart count) reaches the browser's query cache before React hydrates the cached,
 * anonymous page; reading it during hydration would draw something the server never drew. Gate it
 * on this and the first client render matches the shell, then updates at once.
 */
export function useHydrated(): boolean {
    return useSyncExternalStore(
        noSubscription,
        () => true,
        () => false,
    );
}
