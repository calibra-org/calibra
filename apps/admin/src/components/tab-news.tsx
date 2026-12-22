"use client";

import { useTabNews, useTabSeen } from "@raayti/panel-kit/tab";
import { countNews, type NewsItem, parseSeenNews, rememberNews } from "@raayti/shared/tab";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { type AdminNotification, useNotifications } from "#/lib/queries/notifications";
import { useShop } from "#/lib/shop/shop-context";

/**
 * What is worth a mark on the tab: someone is waiting for this shop, or money came in. The rest
 * (low stock, a finished file, a review to approve) keeps to the bell, or the mark would be on all
 * day and mean nothing.
 */
const NEWS_TYPES: ReadonlySet<string> = new Set([
    "order.placed",
    "sales_invoice.paid",
    "sales_invoice.stock_blocked",
    "return.requested",
    "support.replied",
    "support.awaiting_you",
    "ai.approval_requested",
]);

/** A tab in the background waits this long: the same news may be read in another tab meanwhile. */
const SETTLE_MS = 1_500;
/** Writes in this tab; the browser's own `storage` event only tells the other tabs. */
const WRITTEN = "raayti:tab-seen";

function toNews(item: AdminNotification): NewsItem {
    return { id: item.id, wanted: NEWS_TYPES.has(item.type) && item.read_at === null, waiting: !item.attention };
}

function subscribe(listener: () => void): () => void {
    window.addEventListener("storage", listener);
    window.addEventListener(WRITTEN, listener);
    return () => {
        window.removeEventListener("storage", listener);
        window.removeEventListener(WRITTEN, listener);
    };
}

function read(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function useDelayed(value: number, ms: number): number {
    const [settled, setSettled] = useState(0);
    useEffect(() => {
        const timer = window.setTimeout(() => setSettled(value), value === 0 ? 0 : ms);
        return () => window.clearTimeout(timer);
    }, [value, ms]);
    return value === 0 ? 0 : settled;
}

function ShopNews({ storageKey }: { storageKey: string }) {
    const { items, isSuccess, hasNextPage } = useNotifications();
    const news = useMemo(() => items.map(toNews), [items]);
    const raw = useSyncExternalStore(
        subscribe,
        () => read(storageKey),
        () => null,
    );
    const seen = useMemo(() => parseSeenNews(raw), [raw]);
    const here = useTabSeen();

    useEffect(() => {
        if (!isSuccess || (seen !== null && !here)) return;
        const next = JSON.stringify(rememberNews(news, seen, hasNextPage));
        if (next === raw) return;
        try {
            window.localStorage.setItem(storageKey, next);
            window.dispatchEvent(new Event(WRITTEN));
        } catch {
            /** Storage is blocked: nothing is remembered, so nothing is ever called new. */
        }
    }, [isSuccess, here, news, seen, raw, hasNextPage, storageKey]);

    useTabNews(useDelayed(countNews(news, seen), SETTLE_MS));
    return null;
}

/**
 * The tab's «(۲)» and red dot: what arrived in this shop since the person last looked at any of its
 * tabs. Not the bell's unread count, which can stand for weeks; coming back clears this one. An
 * operator in a support session sees none and leaves no trace.
 */
export function TabNews() {
    const { account, shop, impersonatedBy } = useShop();
    return impersonatedBy === null ? <ShopNews storageKey={`raayti.admin.tabSeen:${account.id}:${shop}`} /> : null;
}
