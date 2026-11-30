"use client";

import { useSyncExternalStore } from "react";

/** Whether a media query matches, live (the editor shell is client-only, so no server snapshot is needed beyond `false`). */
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
