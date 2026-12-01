"use client";

import {
    createLinkSearch,
    type LinkSearchParams,
    type LinkSearchResult,
    type LinkSearchState,
    type LinkTarget,
    type LinkValue,
    linkKey,
    linkRef,
    pushRecent,
    readRecents,
    type ResolvedLinkPath,
    resolveQueryString,
    searchQueryString,
    writeRecents,
} from "@calibra/links";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import type { EditorApi } from "../../state/api";
import { useEditorStore } from "../../state/context";

/**
 * The picker's data layer in the editor: the shared search controller (`@calibra/links`) wired to
 * the editor BFF, a chip cache filled by search results and a batched resolve, and the recents kept
 * in this browser. Nothing here renders.
 */

/** Targets seen this session, by {@link linkKey}: a picked or resolved target renders its chip at once. */
const targets = new Map<string, LinkTarget>();
const listeners = new Set<() => void>();
let version = 0;

function remember(list: readonly LinkTarget[]): void {
    if (list.length === 0) return;
    for (const target of list) targets.set(target.key, target);
    version += 1;
    for (const listener of listeners) listener();
}

/** Keys being resolved, so a list of chips asks once. */
const inflight = new Set<string>();
const missing = new Set<string>();
let queue: LinkValue[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush(api: EditorApi): void {
    timer = null;
    const batch = queue;
    queue = [];
    const query = resolveQueryString(batch);
    if (!query) return;
    void api.request<{ targets: LinkTarget[] }>("GET", `links/resolve?${query}`).then((res) => {
        const keys = batch.map(linkKey);
        for (const key of keys) inflight.delete(key);
        if (!res.ok) return;
        remember(res.data.targets);
        for (const key of keys) if (!targets.has(key)) missing.add(key);
        version += 1;
        for (const listener of listeners) listener();
    });
}

function request(api: EditorApi, link: LinkValue): void {
    const key = linkKey(link);
    if (targets.has(key) || inflight.has(key) || missing.has(key) || !linkRef(link)) return;
    inflight.add(key);
    queue.push(link);
    if (timer === null) timer = setTimeout(() => flush(api), 0);
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Puts targets into the chip cache (search results, a pasted link's match). */
export function rememberTargets(list: readonly LinkTarget[]): void {
    remember(list);
}

/** The cached target name of `link`, if it was resolved already (a drag handle's accessible name). */
export function cachedTargetLabel(link: LinkValue): string | null {
    return targets.get(linkKey(link))?.label ?? null;
}

/** What a chip shows for `link`: the resolved target, `"missing"` (gone / foreign), or `null` while loading. */
export function useLinkTarget(link: LinkValue | null): LinkTarget | "missing" | null {
    const store = useEditorStore();
    useSyncExternalStore(
        subscribe,
        () => version,
        () => version,
    );
    useEffect(() => {
        if (link) request(store.api, link);
    }, [link, store]);
    if (!link) return null;
    const key = linkKey(link);
    if (missing.has(key)) return "missing";
    return targets.get(key) ?? null;
}

/** The shared search controller on the editor BFF, driven by `params`; `retry` re-asks after an error. */
export function useLinkSearch(params: LinkSearchParams, enabled: boolean): { state: LinkSearchState; retry: () => void } {
    const store = useEditorStore();
    const search = useMemo(
        () =>
            createLinkSearch(async (next) => {
                const res = await store.api.request<LinkSearchResult>("GET", `links/search?${searchQueryString(next)}`);
                if (!res.ok) throw new Error(res.error.code);
                remember([...res.data.results, ...res.data.trail]);
                return res.data;
            }),
        [store],
    );
    /** `cancel`, not `dispose`: Strict Mode replays effects, and a disposed controller never searches again. */
    useEffect(() => () => search.cancel(), [search]);
    const { q, group, parent } = params;
    useEffect(() => {
        if (enabled) search.set({ q, group, parent });
    }, [search, enabled, q, group, parent]);
    const state = useSyncExternalStore(search.subscribe, search.getState, search.getState);
    return { state, retry: search.retry };
}

/** Asks the API which structured link a pasted shop path stands for (`/category/phones` → category 12). */
export async function lookupPath(api: EditorApi, path: string): Promise<ResolvedLinkPath | null> {
    const res = await api.request<{ paths: ResolvedLinkPath[] }>("GET", `links/resolve?${resolveQueryString([], [path])}`);
    if (!res.ok) return null;
    const found = res.data.paths[0] ?? null;
    if (found?.target) remember([found.target]);
    return found;
}

const RECENTS_KEY = "calibra.composer.link-recents";

function storage(): Storage | null {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

let recentsCache: LinkTarget[] | null = null;
const recentsListeners = new Set<() => void>();
const NO_RECENTS: LinkTarget[] = [];

function recentsSnapshot(): LinkTarget[] {
    recentsCache ??= readRecents(storage(), RECENTS_KEY);
    return recentsCache;
}

/** The merchant's recently picked targets in this browser (none on the server). */
export function useRecents(): { recents: LinkTarget[]; add: (target: LinkTarget) => void } {
    const recents = useSyncExternalStore(
        (listener) => {
            recentsListeners.add(listener);
            return () => recentsListeners.delete(listener);
        },
        recentsSnapshot,
        () => NO_RECENTS,
    );
    return {
        recents,
        add: (target) => {
            recentsCache = pushRecent(recentsSnapshot(), target);
            writeRecents(storage(), RECENTS_KEY, recentsCache);
            for (const listener of recentsListeners) listener();
        },
    };
}
