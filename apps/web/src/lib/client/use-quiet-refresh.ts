"use client";

import { usePathname, useRouter } from "next/navigation";
import { startTransition, useEffect, useRef } from "react";

import {
    STALE_DYNAMIC_MS,
    clearFreshness,
    freshnessKey,
    freshnessOf,
    isClientLivePath,
    isLivePath,
    markFresh,
    notifyCartRevisit,
    notifyRouterInvalidated,
    revisitAction,
} from "./router-freshness";

/** A `popstate` this recent means the pathname change came from back / forward. */
const TRAVERSAL_WINDOW_MS = 1000;

/**
 * Show first, refresh quietly: when a navigation lands on a page the router served from its client
 * cache and that page is older than a minute (five for back / forward; live pages such as the
 * account: any age), the route is re-rendered on the server inside a transition. The cart page is
 * live too, but its lines are the cart query: a revisit re-reads that (`GET /api/cart`) instead, so
 * visiting the cart never empties the router cache. The cached page stays on screen, with no
 * skeleton, until the new payload replaces it in place. A page the server just rendered is never
 * refreshed again. Never runs in the Composer's canvas frame (`?_cmp`), which refreshes itself.
 *
 * Mounted once, by the template's client providers.
 */
export function useQuietRefresh(): void {
    const router = useRouter();
    const pathname = usePathname();
    const lastTraversal = useRef(0);
    const first = useRef(true);

    useEffect(() => {
        const onPop = () => {
            lastTraversal.current = Date.now();
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    }, []);

    useEffect(() => {
        const { href, search } = window.location;
        if (search.includes("_cmp")) return;
        const key = freshnessKey(href);
        const now = Date.now();
        if (first.current) {
            first.current = false;
            markFresh(key, STALE_DYNAMIC_MS, now);
            return;
        }
        const path = new URL(href).pathname;
        const action = revisitAction({
            entry: freshnessOf(key),
            now,
            traversal: now - lastTraversal.current < TRAVERSAL_WINDOW_MS,
            live: isLivePath(path),
        });
        if (action === "cached") return;
        if (action === "refresh" && isClientLivePath(path)) {
            /** The cart page shows the cart query: re-read it, keep the router cache. */
            notifyCartRevisit();
            markFresh(key, STALE_DYNAMIC_MS, now);
            return;
        }
        if (action === "refresh") {
            /** A refresh empties the router's whole client cache, not just this page (see router-freshness). */
            clearFreshness();
            notifyRouterInvalidated();
            startTransition(() => router.refresh());
        }
        markFresh(key, STALE_DYNAMIC_MS, now);
    }, [pathname, router]);
}
