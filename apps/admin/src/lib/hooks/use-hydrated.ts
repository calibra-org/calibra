"use client";

import { useSyncExternalStore } from "react";

/** Never notifies: the flag only needs its server vs client snapshot. */
function subscribeNever(): () => void {
    return () => undefined;
}

/**
 * `false` on the server and while React hydrates, `true` afterwards (and on every client-side
 * mount). Gate anything whose first client render could differ from the server HTML on it, such as
 * a value read from a query cache the shell may already have filled before a page's boundary hydrates.
 */
export function useHydrated(): boolean {
    return useSyncExternalStore(
        subscribeNever,
        () => true,
        () => false,
    );
}
