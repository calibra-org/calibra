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
} from "@raayti/links";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { shopStorageKey } from "#/lib/shop/shop-storage";

import { apiGet } from "./api-client";

/**
 * The link picker's data layer: the shared search controller from `@raayti/links` wired to the
 * same-origin admin proxy (`/api/admin/links/*`), a chip cache filled by search results and a
 * batched resolve, and the recently picked targets kept in this browser. Nothing here renders.
 *
 * Deliberately not TanStack Query: `createLinkSearch` already debounces, aborts, caches and keeps
 * stale results on screen, and it is the same controller the storefront editor uses.
 */

/** Targets seen this session, by locale + {@link linkKey}, so a picked or resolved chip renders at once. */
const targets = new Map<string, LinkTarget>();
/** Keys the API answered "not found / not yours" for. */
const missing = new Set<string>();
/** Keys being resolved, so a page of chips asks once. */
const inflight = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function cacheKey(locale: string, key: string): string {
    return `${locale}|${key}`;
}

function notify(): void {
    version += 1;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function getVersion(): number {
    return version;
}

/** Puts targets into the chip cache (search results, the tree trail, a pasted link's match). */
export function rememberTargets(locale: string, list: readonly LinkTarget[]): void {
    if (list.length === 0) return;
    for (const target of list) {
        targets.set(cacheKey(locale, target.key), target);
        missing.delete(cacheKey(locale, target.key));
    }
    notify();
}

interface ResolveResponse {
    data: { targets: LinkTarget[]; paths: ResolvedLinkPath[] };
}

/** Links waiting for the next batched resolve, per locale. */
const queues = new Map<string, LinkValue[]>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function flushQueues(): void {
    flushTimer = null;
    const batches = [...queues.entries()];
    queues.clear();
    for (const [locale, batch] of batches) {
        const query = resolveQueryString(batch);
        const keys = batch.map((link) => cacheKey(locale, linkKey(link)));
        if (!query) {
            for (const key of keys) inflight.delete(key);
            continue;
        }
        apiGet<ResolveResponse>(`links/resolve?${query}`, { locale }).then(
            (res) => {
                for (const key of keys) inflight.delete(key);
                for (const target of res.data.targets) targets.set(cacheKey(locale, target.key), target);
                for (const key of keys) if (!targets.has(key)) missing.add(key);
                notify();
            },
            () => {
                /** A failed resolve keeps the chip in its loading look; the next mount asks again. */
                for (const key of keys) inflight.delete(key);
                notify();
            },
        );
    }
}

function requestResolve(locale: string, link: LinkValue): void {
    const key = cacheKey(locale, linkKey(link));
    if (!linkRef(link) || targets.has(key) || missing.has(key) || inflight.has(key)) return;
    inflight.add(key);
    const queue = queues.get(locale) ?? [];
    queue.push(link);
    queues.set(locale, queue);
    if (flushTimer === null) flushTimer = setTimeout(flushQueues, 0);
}

/**
 * What a chip shows for an entity link: the resolved target, `"missing"` when the API found nothing
 * (deleted, or not this shop's), or `null` while it loads. Chips on one screen share one request.
 * Non-entity links (pages, searches, addresses) are described in the browser, not here.
 */
export function useLinkTarget(link: LinkValue | null): LinkTarget | "missing" | null {
    const locale = useLocale();
    useSyncExternalStore(subscribe, getVersion, getVersion);
    useEffect(() => {
        if (link) requestResolve(locale, link);
    }, [link, locale]);
    if (!link || !linkRef(link)) return null;
    const key = cacheKey(locale, linkKey(link));
    if (missing.has(key)) return "missing";
    return targets.get(key) ?? null;
}

/**
 * The shared search controller on the admin proxy, driven by `params`. While `enabled` is false
 * (the panel is showing a pasted address, or typing an external one) it keeps its last state.
 */
export function useLinkSearch(params: LinkSearchParams, enabled: boolean): LinkSearchState & { retry: () => void } {
    const locale = useLocale();
    const search = useMemo(
        () =>
            createLinkSearch(async (next, signal) => {
                const qs = searchQueryString(next);
                const res = await apiGet<{ data: LinkSearchResult }>(qs ? `links/search?${qs}` : "links/search", {
                    locale,
                    signal,
                });
                rememberTargets(locale, [...res.data.results, ...res.data.trail]);
                return res.data;
            }),
        [locale],
    );
    /** `cancel`, not `dispose`: Strict Mode replays effects, and a disposed controller never searches again. */
    useEffect(() => () => search.cancel(), [search]);
    const { q, group, parent } = params;
    useEffect(() => {
        if (enabled) search.set({ q, group, parent });
    }, [search, enabled, q, group, parent]);
    const state = useSyncExternalStore(search.subscribe, search.getState, search.getState);
    const retry = useCallback(() => search.retry(), [search]);
    return { ...state, retry };
}

/** Asks the API which structured link a pasted shop path stands for (`/category/phones` → category 12). */
export async function lookupLinkPath(locale: string, path: string, signal?: AbortSignal): Promise<ResolvedLinkPath | null> {
    const res = await apiGet<ResolveResponse>(`links/resolve?${resolveQueryString([], [path])}`, { locale, signal });
    const found = res.data.paths[0] ?? null;
    if (found?.target) rememberTargets(locale, [found.target]);
    return found;
}

/** localStorage key of the admin's recently picked link targets. */
export const LINK_RECENTS_KEY = "raayti.admin.link-recents";

function storage(): Storage | null {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

const recentListeners = new Set<() => void>();
const NO_RECENTS: LinkTarget[] = [];
/** The parsed recents and the raw stored string they came from: re-parsed only when storage changed. */
let recentsSnapshot: { raw: string | null; list: LinkTarget[] } = { raw: null, list: NO_RECENTS };

function subscribeRecents(listener: () => void): () => void {
    recentListeners.add(listener);
    /** Another tab picked a link. */
    const onStorage = (event: StorageEvent) => {
        if (event.key === shopStorageKey(LINK_RECENTS_KEY) || event.key === null) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
        recentListeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

function readRaw(): string | null {
    try {
        return storage()?.getItem(shopStorageKey(LINK_RECENTS_KEY)) ?? null;
    } catch {
        return null;
    }
}

function recentsClientSnapshot(): LinkTarget[] {
    const raw = readRaw();
    if (raw !== recentsSnapshot.raw) {
        recentsSnapshot = { raw, list: raw === null ? NO_RECENTS : readRecents(storage(), shopStorageKey(LINK_RECENTS_KEY)) };
    }
    return recentsSnapshot.list;
}

function recentsServerSnapshot(): LinkTarget[] {
    return NO_RECENTS;
}

/** Puts `target` first in the recents (deduped, capped) and tells every open picker. */
export function addLinkRecent(target: LinkTarget): void {
    writeRecents(
        storage(),
        shopStorageKey(LINK_RECENTS_KEY),
        pushRecent(readRecents(storage(), shopStorageKey(LINK_RECENTS_KEY)), target),
    );
    for (const listener of recentListeners) listener();
}

/** The recently picked targets in this browser (empty on the server, so hydration never differs). */
export function useLinkRecents(): { recents: LinkTarget[]; add: (target: LinkTarget) => void } {
    const recents = useSyncExternalStore(subscribeRecents, recentsClientSnapshot, recentsServerSnapshot);
    return { recents, add: addLinkRecent };
}
