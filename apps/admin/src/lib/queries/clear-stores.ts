"use client";

import { queryStorePrefix } from "./query-errors";

/**
 * Deletes every per-shop query-cache database of this origin. Runs after sign-out (the login page
 * with `?signedOut=1`), so the next person at a shared computer never gets the previous account's
 * dashboard snapshot painted from IndexedDB. Best effort: a browser without
 * `indexedDB.databases()` keeps the stores, which are already keyed by account and age out in 24h.
 */
export async function clearQueryStores(): Promise<void> {
    if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return;
    const prefix = queryStorePrefix(window.location.host);
    const databases = await indexedDB.databases().catch(() => []);
    for (const { name } of databases) {
        if (typeof name === "string" && name.startsWith(prefix)) indexedDB.deleteDatabase(name);
    }
}
