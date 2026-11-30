import type { LinkTarget } from "./rank";
import type { LinkGroup } from "./registry";

/**
 * The picker's search client, framework-agnostic so the storefront editor and the admin share it
 * (each wraps it in a tiny `useSyncExternalStore` hook). It debounces typing, aborts the request a
 * newer one replaced, answers repeated queries from a small in-memory cache, and keeps the previous
 * results on screen (`stale`) while the next ones load, so the list never collapses to a spinner
 * between keystrokes.
 */

/** What the picker asks for: a query, a kind filter and, in the tree, the parent category. */
export interface LinkSearchParams {
    q: string;
    group: LinkGroup | "all";
    /** Category id whose children the tree shows (`null` = top level). Only used with an empty `q`. */
    parent: number | null;
}

/** The API's answer (`GET …/links/search`). */
export interface LinkSearchResult {
    /** `suggest` (empty query), `browse` (category tree) or `search`. */
    mode: "search" | "suggest" | "browse";
    results: LinkTarget[];
    /** In `browse` mode: the categories from the top level down to `parent`. */
    trail: LinkTarget[];
}

export interface LinkSearchState {
    params: LinkSearchParams;
    status: "idle" | "loading" | "ready" | "error";
    data: LinkSearchResult | null;
    /** `data` answers older params (shown dimmed while the new answer loads). */
    stale: boolean;
}

export type LinkSearchFetcher = (params: LinkSearchParams, signal: AbortSignal) => Promise<LinkSearchResult>;

export interface LinkSearchController {
    getState(): LinkSearchState;
    subscribe(listener: () => void): () => void;
    /** Changes the params; typing is debounced, filter / tree changes go out at once. */
    set(params: LinkSearchParams): void;
    retry(): void;
    /** Drops the pending debounce and request; the controller stays usable (an effect cleanup). */
    cancel(): void;
    dispose(): void;
}

export interface LinkSearchOptions {
    debounceMs?: number;
    cacheSize?: number;
    /** Injected timers (tests). */
    setTimer?: (callback: () => void, ms: number) => unknown;
    clearTimer?: (handle: unknown) => void;
}

/** The cache key of a request. */
export function searchKey(params: LinkSearchParams): string {
    const q = params.q.trim().replace(/\s+/g, " ").toLowerCase();
    return `${params.group}|${q ? "" : (params.parent ?? "root")}|${q}`;
}

export function createLinkSearch(fetcher: LinkSearchFetcher, options: LinkSearchOptions = {}): LinkSearchController {
    const debounceMs = options.debounceMs ?? 160;
    const cacheSize = options.cacheSize ?? 40;
    const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    const cache = new Map<string, LinkSearchResult>();
    const listeners = new Set<() => void>();
    let state: LinkSearchState = { params: { q: "", group: "all", parent: null }, status: "idle", data: null, stale: false };
    let timer: unknown = null;
    let controller: AbortController | null = null;
    let disposed = false;

    const emit = (next: LinkSearchState) => {
        state = next;
        for (const listener of listeners) listener();
    };

    const remember = (key: string, result: LinkSearchResult) => {
        cache.delete(key);
        cache.set(key, result);
        while (cache.size > cacheSize) cache.delete(cache.keys().next().value!);
    };

    const run = (params: LinkSearchParams) => {
        controller?.abort();
        const key = searchKey(params);
        const cached = cache.get(key);
        if (cached) {
            emit({ params, status: "ready", data: cached, stale: false });
            return;
        }
        const current = new AbortController();
        controller = current;
        emit({ params, status: "loading", data: state.data, stale: state.data !== null });
        fetcher(params, current.signal).then(
            (result) => {
                if (current.signal.aborted || disposed) return;
                remember(key, result);
                emit({ params, status: "ready", data: result, stale: false });
            },
            () => {
                if (current.signal.aborted || disposed) return;
                emit({ params, status: "error", data: state.data, stale: state.data !== null });
            },
        );
    };

    return {
        getState: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        set(params) {
            if (disposed) return;
            if (timer !== null) clearTimer(timer);
            timer = null;
            const typing = params.q !== state.params.q && params.q.trim() !== "";
            const cached = cache.has(searchKey(params));
            if (!typing || cached) {
                run(params);
                return;
            }
            emit({ ...state, params, status: "loading", stale: state.data !== null });
            timer = setTimer(() => {
                timer = null;
                run(params);
            }, debounceMs);
        },
        retry() {
            cache.delete(searchKey(state.params));
            run(state.params);
        },
        cancel() {
            if (timer !== null) clearTimer(timer);
            timer = null;
            controller?.abort();
        },
        dispose() {
            disposed = true;
            if (timer !== null) clearTimer(timer);
            controller?.abort();
            listeners.clear();
        },
    };
}
