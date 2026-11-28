"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Subscribe to a CSS media query. Returns `false` on the server and during hydration, then the live
 * match — so callers should treat `false` as the conservative / mobile-safe default.
 */
export function useMediaQuery(query: string): boolean {
    const subscribe = useCallback(
        (onChange: () => void) => {
            const list = window.matchMedia(query);
            list.addEventListener("change", onChange);
            return () => list.removeEventListener("change", onChange);
        },
        [query],
    );
    return useSyncExternalStore(
        subscribe,
        () => window.matchMedia(query).matches,
        () => false,
    );
}

/** Tailwind's `md` breakpoint (48rem). Below it, side sheets run full-bleed. */
export const MD_UP_QUERY = "(min-width: 48rem)";
