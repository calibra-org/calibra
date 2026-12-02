"use client";

import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { type Query, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
    type PersistQueryClientOptions,
    persistQueryClientRestore,
    persistQueryClientSubscribe,
    removeOldestQuery,
} from "@tanstack/react-query-persist-client";
import { createStore, del, get, set } from "idb-keyval";
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";

import { skipUnchangedWrites } from "./persist";

const ReactQueryDevtools =
    process.env.NODE_ENV === "development"
        ? lazy(() => import("@tanstack/react-query-devtools").then((m) => ({ default: m.ReactQueryDevtools })))
        : null;

/**
 * 24-hour budget. Anything older than this is discarded on rehydrate, so a tab left open for days
 * never resurfaces stale dashboard numbers from yesterday.
 */
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Bumped whenever the persisted query shape changes (queryFn return type, queryKey schema). A
 * mismatch wipes the cache instead of trying to rehydrate stale entries into new types.
 *
 * Bumped to "v2" on the namespace-per-origin + refetch-on-mount fix so any browser carrying a
 * pre-existing "v1" cache (which could have absorbed an empty snapshot from a now-purged spin)
 * gets a clean rehydrate on first load.
 */
const PERSIST_BUSTER = "v2";

const STORE_KEY = "react-query-cache";

/**
 * Per-origin IDB database name. Different spins / staging / production all hit different
 * origins (`admin.<slug>.raayti.localhost:<caddyHttps>`, `admin.staging.example.com`, …); giving
 * each its own IDB database prevents one environment's cache from rehydrating into another.
 * Falls back to a stable name on the server (the persister is window-only anyway, but the
 * function gets evaluated during static analysis too).
 */
function storeName(): string {
    if (typeof window === "undefined") return "raayti-admin-query-cache";
    return `raayti-admin-query-cache:${window.location.host}`;
}

/** How long data counts as fresh, per query family. */
const LIST_STALE_MS = 30 * 1000;
const ANALYTICS_STALE_MS = 2 * 60 * 1000;
const SETTINGS_STALE_MS = 10 * 60 * 1000;

/**
 * A query that comes back 401 means the session is gone (the BFF has already cleared the cookie).
 * A page reused from the router cache (`staleTimes`) never renders on the server, so nothing else
 * would bounce the operator to the sign-in page: do it here, once, with a full load so no state of
 * the old session survives.
 */
let signingOut = false;
function redirectOnUnauthorized(error: unknown): void {
    if (signingOut || typeof window === "undefined") return;
    if ((error as { status?: unknown } | null)?.status !== 401) return;
    signingOut = true;
    const prefix = document.documentElement.lang === "en" ? "/en" : "";
    window.location.assign(`${prefix}/login`);
}

/**
 * Builds a QueryClient with admin-panel defaults:
 *
 * - `staleTime: 30 s` for everything not named below (lists, records, counts): a page the operator
 *   comes back to within half a minute paints from the cache with no request, and anything older
 *   refetches in the background on mount while the cached rows stay on screen. Hooks that set their
 *   own `staleTime` keep it.
 * - Analytics (`["analytics", …]`) 2 min; settings (`["admin", "settings", …]`) 10 min, since only
 *   a save changes them and the save writes the cache itself.
 * - The persisted dashboard (`["dashboard", …]`) keeps `refetchOnMount: "always"`: its snapshot can
 *   come back from IndexedDB a day old (or from an empty environment), so every mount still asks the
 *   network, and the snapshot is only the optimistic first paint.
 * - `gcTime: 30 min` so a hot back-nav has the data ready for the optimistic first paint.
 * - `retry: 1` (keeps the UI snappy when the API is down without spinning on every render).
 * - `refetchOnWindowFocus: true` (operators bouncing between admin and another tab want fresh
 *   numbers once they are stale).
 */
function buildClient(): QueryClient {
    const client = new QueryClient({
        queryCache: new QueryCache({ onError: redirectOnUnauthorized }),
        defaultOptions: {
            queries: {
                staleTime: LIST_STALE_MS,
                gcTime: 30 * 60 * 1000,
                retry: 1,
                refetchOnWindowFocus: true,
                refetchOnMount: true,
            },
        },
    });
    client.setQueryDefaults(["dashboard"], { staleTime: 5 * 60 * 1000, refetchOnMount: "always" });
    client.setQueryDefaults(["analytics"], { staleTime: ANALYTICS_STALE_MS });
    client.setQueryDefaults(["admin", "settings"], { staleTime: SETTINGS_STALE_MS });
    return client;
}

/**
 * idb-keyval storage adapter shaped like the Web Storage API the async-storage persister expects.
 * Lives in a per-origin IDB database (see {@link storeName}) so it doesn't collide with other
 * idb-keyval consumers AND so different environments don't pollute each other's cache. The DB
 * can be wiped wholesale via the browser's site-data UI when needed.
 */
function buildPersister() {
    if (typeof window === "undefined") return undefined;
    const idbStore = createStore(storeName(), "kv");
    const persister = createAsyncStoragePersister({
        storage: {
            getItem: async (key) => {
                const value = await get(key, idbStore);
                return typeof value === "string" ? value : null;
            },
            setItem: (key, value) => set(key, value, idbStore),
            removeItem: (key) => del(key, idbStore),
        },
        key: STORE_KEY,
        throttleTime: 1000,
        /** Quietly evict the oldest query if the serialized cache grows past browser quotas. */
        retry: removeOldestQuery,
    });
    return skipUnchangedWrites(persister);
}

/**
 * Restrict persistence to keys we know are safe to rehydrate. Any query rooted at one of these
 * tags survives full reloads; everything else stays in-memory only and refetches on next mount.
 */
const PERSIST_ROOTS = new Set(["dashboard"]);

function shouldDehydrateQuery(query: Query): boolean {
    const root = query.queryKey[0];
    return typeof root === "string" && PERSIST_ROOTS.has(root) && query.state.status === "success";
}

/**
 * Restores the persisted snapshot into the live cache *alongside* the first fetches instead of in
 * front of them, then mirrors later changes back to IndexedDB.
 *
 * `PersistQueryClientProvider` holds every `useQuery` in the tree until the restore finishes (IDB
 * open + read + parse + hydrate), which delayed each route's first API request by 250-600ms at 4x CPU
 * — for a dashboard-only snapshot most routes never read. Here queries fetch at once; when the
 * snapshot lands, `hydrate` only fills queries whose cached data is older than the snapshot's, so a
 * response that already arrived is never overwritten. The subscription starts after the restore, so
 * the empty pre-restore cache is never written over the stored snapshot.
 */
function usePersistedCache(client: QueryClient, persister: ReturnType<typeof buildPersister>): void {
    useEffect(() => {
        if (persister === undefined) return;
        const options: PersistQueryClientOptions = {
            queryClient: client,
            persister,
            maxAge: CACHE_MAX_AGE_MS,
            buster: PERSIST_BUSTER,
            dehydrateOptions: { shouldDehydrateQuery },
        };
        let active = true;
        let unsubscribe: (() => void) | undefined;
        void persistQueryClientRestore(options)
            .catch(() => undefined)
            .then(() => {
                if (active) unsubscribe = persistQueryClientSubscribe(options);
            });
        return () => {
            active = false;
            unsubscribe?.();
        };
    }, [client, persister]);
}

/**
 * Holds the QueryClient for the authenticated admin tree. Created lazily inside `useState` so each
 * browser session gets exactly one client (React Strict Mode + Fast Refresh both call the render
 * twice but `useState`'s initializer only runs once per mount); SSR renders construct their own
 * one-shot client that is discarded immediately after streaming finishes.
 *
 * On the client, the cache is mirrored to IndexedDB so a full reload still paints the previous
 * dashboard snapshot before the network arrives — `staleTime` then drives the background refetch.
 *
 * @see {@link https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr}
 */
/** Never notifies: the hydrated flag below only needs its server vs client snapshot. */
function subscribeNever(): () => void {
    return () => undefined;
}

/**
 * `false` on the server and during hydration, `true` afterwards. The devtools are kept out of the
 * SSR tree with it: when a page opens on a `?sheets=` deep link, Base UI's modal marks every
 * sibling of the open sheet `aria-hidden` + `inert` before hydration, and the devtools container
 * then mismatches its server HTML.
 */
function useHydrated(): boolean {
    return useSyncExternalStore(
        subscribeNever,
        () => true,
        () => false,
    );
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
    const [client] = useState(buildClient);
    const [persister] = useState(buildPersister);

    const hydrated = useHydrated();
    usePersistedCache(client, persister);

    const devtools =
        ReactQueryDevtools !== null && hydrated ? (
            <Suspense fallback={null}>
                <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
            </Suspense>
        ) : null;

    return (
        <QueryClientProvider client={client}>
            {children}
            {devtools}
        </QueryClientProvider>
    );
}
