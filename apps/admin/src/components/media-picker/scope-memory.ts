import { ALL_SCOPE, type MediaScope, scopeFromSearch, writeScope } from "#/components/media-library/library-model";
import { shopStorageKey } from "#/lib/shop/shop-storage";

/** Per-tab convenience: the folder or group the picker showed last (session storage, safe to lose). */
const STORAGE_KEY = "raayti.media-picker.scope";

/** In-memory fallback when session storage is blocked (a private window): holds for this visit. */
let memory: string | null = null;

type ScopeStorage = Pick<Storage, "getItem" | "setItem">;

function sessionStore(): ScopeStorage | null {
    try {
        return typeof window === "undefined" ? null : window.sessionStorage;
    } catch {
        return null;
    }
}

/** The scope the picker showed last in this tab, or `null` when it has not been opened yet. */
export function readRememberedScope(storage: ScopeStorage | null = sessionStore()): MediaScope | null {
    let raw = memory;
    try {
        /** Working storage is the source of truth; the memory only stands in when there is none. */
        if (storage !== null) raw = storage.getItem(shopStorageKey(STORAGE_KEY));
    } catch {
        raw = memory;
    }
    if (raw === null) return null;
    return scopeFromSearch(new URLSearchParams(raw));
}

/** Remembers the scope for the next opening (same `folder=` / `group=` encoding as `/media`'s URL). */
export function rememberScope(scope: MediaScope, storage: ScopeStorage | null = sessionStore()): void {
    const raw = writeScope(new URLSearchParams(), scope).toString();
    memory = raw;
    try {
        storage?.setItem(shopStorageKey(STORAGE_KEY), raw);
    } catch {
        /** Storage blocked or full: the in-memory value holds for this visit. */
    }
}

/**
 * Where the picker opens: the consumer's folder or group when it names one (a product gallery can
 * open on «محصولات»), else the last place the operator looked in this tab, else everything.
 */
export function startScope(initial: MediaScope | undefined, remembered: MediaScope | null): MediaScope {
    return initial ?? remembered ?? ALL_SCOPE;
}
