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
import { lazy, Suspense, useEffect, useState } from "react";

import { useHydrated } from "#/lib/hooks/use-hydrated";

import { skipUnchangedWrites } from "./persist";
import { ACCESS_RELOAD_MARKER, queryErrorAction, queryStoreName } from "./query-errors";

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

/** How long data counts as fresh, per query family. */
const LIST_STALE_MS = 30 * 1000;
const ANALYTICS_STALE_MS = 2 * 60 * 1000;
const SETTINGS_STALE_MS = 10 * 60 * 1000;

/**
 * A query that fails about the sign-in or the membership (`queryErrorAction`): a 401 sends the
 * browser to sign in with `next` set to this page (the BFF already cleared the cookie, and a page
 * reused from the router cache never renders on the server, so nothing else would); a removed
 * membership, a lowered role or a closed shop reloads once so the server layout decides. Both are
 * full loads, so no state of the old access survives.
 */
let leaving = false;
function onQueryError(error: unknown): void {
    if (leaving || typeof window === "undefined") return;
    const marker = readReloadMarker();
    const action = queryErrorAction(error, {
        locale: document.documentElement.lang,
        current: `${window.location.pathname}${window.location.search}`,
        now: Date.now(),
        lastReloadAt: marker,
    });
    if (action.kind === "none") return;
    leaving = true;
    if (action.kind === "signIn") {
        window.location.assign(action.href);
        return;
    }
    try {
        window.sessionStorage.setItem(ACCESS_RELOAD_MARKER, String(Date.now()));
    } catch {
        /** Storage refused (private mode): the reload still happens, only the loop guard is lost. */
    }
    window.location.reload();
}

function readReloadMarker(): number | null {
    try {
        const raw = window.sessionStorage.getItem(ACCESS_RELOAD_MARKER);
        const value = raw === null ? Number.NaN : Number(raw);
        return Number.isFinite(value) ? value : null;
    } catch {
        return null;
    }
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
        queryCache: new QueryCache({ onError: onQueryError }),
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
 * Lives in one IDB database per origin, account and shop (`queryStoreName`): different environments
 * never pollute each other, and one shop's dashboard snapshot never paints in another shop or for
 * another account on a shared computer. Sign-out deletes them (`clearQueryStores`).
 */
function buildPersister(accountId: number, shop: string | null) {
    if (typeof window === "undefined" || shop === null) return undefined;
    const idbStore = createStore(queryStoreName(window.location.host, accountId, shop), "kv");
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
 * Holds the QueryClient for one shop's admin tree; the shell keys it by shop, so a switch never
 * carries a cache across. Created lazily inside `useState` so each
 * browser session gets exactly one client (React Strict Mode + Fast Refresh both call the render
 * twice but `useState`'s initializer only runs once per mount); SSR renders construct their own
 * one-shot client that is discarded immediately after streaming finishes.
 *
 * On the client, the cache is mirrored to IndexedDB so a full reload still paints the previous
 * dashboard snapshot before the network arrives — `staleTime` then drives the background refetch.
 *
 * @see {@link https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr}
 */
export function QueryProvider({
    children,
    accountId,
    shop,
}: {
    children: React.ReactNode;
    accountId: number;
    /** `null` on account pages: nothing is persisted there. */
    shop: string | null;
}) {
    const [client] = useState(buildClient);
    const [persister] = useState(() => buildPersister(accountId, shop));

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
