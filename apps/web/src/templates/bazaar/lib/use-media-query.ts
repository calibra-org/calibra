"use client";

import { useSyncExternalStore } from "react";

/** The template's desktop breakpoint (Tailwind `lg`). */
export const DESKTOP_QUERY = "(min-width: 64rem)";

/**
 * Whether a media query matches, live. `false` on the server and during hydration, so callers use it
 * to MOUNT desktop-only widgets (and download their code) only where they can show — never to pick
 * between two visible layouts (that is CSS's job).
 */
export function useMediaQuery(query: string): boolean {
    return useSyncExternalStore(
        (onChange) => {
            const list = window.matchMedia(query);
            list.addEventListener("change", onChange);
            return () => list.removeEventListener("change", onChange);
        },
        () => window.matchMedia(query).matches,
        () => false,
    );
}
