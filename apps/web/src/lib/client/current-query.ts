"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

import { usePathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

/**
 * The query the current page searched for (`/search?q=…`), shared by every search box in the header.
 *
 * Reading the URL's query string (`useSearchParams`) in a component of the cached page shell would
 * make that component, and so the whole header, render per request. Only {@link CurrentQuerySync}
 * reads it, inside a `<Suspense>` hole of the bazaar layout, and publishes the value here; the search
 * boxes subscribe without touching the URL, so the header stays part of the cached shell (the box is
 * empty in the shell HTML and fills in right after hydration on `/search`).
 */
let current = "";
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function publish(query: string): void {
    if (query === current) return;
    current = query;
    for (const listener of listeners) listener();
}

/** The current search query ("" outside `/search`). */
export function useCurrentQuery(): string {
    return useSyncExternalStore(
        subscribe,
        () => current,
        () => "",
    );
}

/** Mirrors the URL's `q` on `/search` into {@link useCurrentQuery}. Render once, inside `<Suspense>`. */
export function CurrentQuerySync() {
    const pathname = usePathname();
    const params = useSearchParams();
    const query = routes.search.matches(pathname) ? (params.get("q") ?? "") : "";
    useEffect(() => publish(query), [query]);
    return null;
}
