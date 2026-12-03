import { parseRecent, RECENT_STORAGE_KEY } from "#/lib/recently-viewed";

/**
 * What a guest's browser keeps for personal recommendations (`docs/recommendations.md` §4.7, D8):
 * nothing new beyond the recently viewed list (`lib/recently-viewed.ts`) except the device's own
 * purchases, used only to keep a just-bought item out of "Deals for you" (a discount on something
 * bought at full price yesterday causes regret). It never leaves the device except inside the one
 * POST body of `/api/recs`; the shopper clears it with the browser's site data.
 *
 * Pure helpers + guarded storage access (private windows can throw on access).
 */

export const PURCHASES_STORAGE_KEY = "raayti.purchases";
/** A purchase excludes the item for this long (§4.8). */
export const PURCHASE_DAYS = 60;
/** The most purchases the browser keeps. */
export const PURCHASES_LIMIT = 100;
/** The no-flash step reserves the personal slot only for a browser with at least this many views (§6.8). */
export const NO_FLASH_MIN_VIEWS = 2;

const DAY_MS = 86_400_000;

export interface PurchaseEntry {
    id: number;
    /** ISO timestamp of the purchase. */
    at: string;
}

/** Parse the stored list, dropping anything malformed or older than {@link PURCHASE_DAYS}. */
export function parsePurchases(raw: string | null | undefined, now: Date): PurchaseEntry[] {
    if (!raw) return [];
    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(value)) return [];
    const seen = new Set<number>();
    const entries: PurchaseEntry[] = [];
    for (const item of value) {
        const id = Number((item as { id?: unknown })?.id);
        const at = String((item as { at?: unknown })?.at ?? "");
        const time = Date.parse(at);
        if (!Number.isInteger(id) || id <= 0 || seen.has(id) || Number.isNaN(time)) continue;
        if (now.getTime() - time > PURCHASE_DAYS * DAY_MS) continue;
        seen.add(id);
        entries.push({ id, at });
    }
    return entries;
}

/** Add an order's products at `now`, newest first, one entry per product, capped. */
export function addPurchases(list: PurchaseEntry[], ids: readonly number[], now: Date): PurchaseEntry[] {
    const fresh = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
    const at = now.toISOString();
    return [...fresh.map((id) => ({ id, at })), ...list.filter((entry) => !fresh.includes(entry.id))].slice(0, PURCHASES_LIMIT);
}

/** Read the device's purchases (empty when storage is unavailable). */
export function readPurchases(now: Date): PurchaseEntry[] {
    try {
        return parsePurchases(window.localStorage.getItem(PURCHASES_STORAGE_KEY), now);
    } catch {
        return [];
    }
}

/** Remember an order's products on this device (best effort). */
export function recordPurchases(ids: readonly number[], now: Date): void {
    try {
        window.localStorage.setItem(PURCHASES_STORAGE_KEY, JSON.stringify(addPurchases(readPurchases(now), ids, now)));
    } catch {
        /** Storage full or blocked: a just-bought item may show up in a deals band, nothing worse. */
    }
}

/**
 * The tiny inline script of the no-flash step (§6.8): before first paint it marks `<html>` with
 * `data-recs="1"` when this browser keeps at least {@link NO_FLASH_MIN_VIEWS} viewed products, so CSS
 * shows a same-size skeleton in personal slots for at most 600 ms instead of the merchant's band
 * that the personal one may replace. Guarded: storage can throw, and the page works without it.
 */
export function noFlashScript(): string {
    return `try{var r=JSON.parse(localStorage.getItem(${JSON.stringify(RECENT_STORAGE_KEY)})||"[]");if(Array.isArray(r)&&r.length>=${NO_FLASH_MIN_VIEWS})document.documentElement.setAttribute("data-recs","1")}catch(e){}`;
}

/** Whether the stored recently viewed list would turn the no-flash step on (the script's rule, testable). */
export function wantsNoFlash(raw: string | null | undefined): boolean {
    return parseRecent(raw).length >= NO_FLASH_MIN_VIEWS;
}
