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
/** "Not interested" (§8.2): product ids this device never wants recommended (or used as seeds). */
export const HIDDEN_STORAGE_KEY = "raayti.recs_hidden";
/** The device's personalization switch (§8.2, D8): `"0"` = off. Absent = on. */
export const PERSONAL_STORAGE_KEY = "raayti.recs_personal";
/** The most "not interested" items the device keeps. */
export const HIDDEN_LIMIT = 100;
/** Fired on this tab when a recommendation control changes (`storage` events only reach other tabs). */
export const RECS_CONTROLS_EVENT = "raayti:recs-controls";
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

/**
 * The products of the device's newest purchase (the order just placed: `recordPurchases` stamps one
 * order's products with one time), for the order confirmation's "For your next order" (§3.4 W13).
 * Needs no clock: the newest entries are the ones that share the latest timestamp.
 */
export function latestPurchaseIds(raw: string | null | undefined): number[] {
    return newestBatch(parseAll(raw));
}

/** Every well-formed entry of the stored list, regardless of age. */
function parseAll(raw: string | null | undefined): PurchaseEntry[] {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        if (!Array.isArray(value)) return [];
        return value.flatMap((item) => {
            const id = Number((item as { id?: unknown })?.id);
            const at = String((item as { at?: unknown })?.at ?? "");
            return Number.isInteger(id) && id > 0 && !Number.isNaN(Date.parse(at)) ? [{ id, at }] : [];
        });
    } catch {
        return [];
    }
}

/** The ids sharing the newest timestamp. */
function newestBatch(entries: readonly PurchaseEntry[]): number[] {
    let latest = Number.NEGATIVE_INFINITY;
    for (const entry of entries) latest = Math.max(latest, Date.parse(entry.at));
    return [...new Set(entries.filter((entry) => Date.parse(entry.at) === latest).map((entry) => entry.id))];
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

/** Parse the stored "not interested" list (positive integer ids, newest first, unique, capped). */
export function parseHidden(raw: string | null | undefined): number[] {
    if (!raw) return [];
    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(value)) return [];
    const ids: number[] = [];
    for (const item of value) {
        if (typeof item === "number" && Number.isInteger(item) && item > 0 && !ids.includes(item)) ids.push(item);
        if (ids.length >= HIDDEN_LIMIT) break;
    }
    return ids;
}

/** Add one id to the front of the list (pure). */
export function addHidden(list: readonly number[], id: number): number[] {
    return [id, ...list.filter((other) => other !== id)].slice(0, HIDDEN_LIMIT);
}

function readKey(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function announce(): void {
    try {
        window.dispatchEvent(new Event(RECS_CONTROLS_EVENT));
    } catch {
        /** No window (tests): nothing listens. */
    }
}

/** The device's "not interested" list (empty when storage is unavailable). */
export function readHidden(): number[] {
    return parseHidden(readKey(HIDDEN_STORAGE_KEY));
}

/** Mark a product "not interested" on this device (best effort). */
export function hideProduct(id: number): void {
    try {
        window.localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(addHidden(readHidden(), id)));
    } catch {
        /** Storage blocked: the card is still removed for this page view. */
    }
    announce();
}

/** Whether personal recommendations are on for this device (default on). */
export function personalOn(raw: string | null | undefined): boolean {
    return raw !== "0";
}

/** Read the device's switch. */
export function readPersonalOn(): boolean {
    return personalOn(readKey(PERSONAL_STORAGE_KEY));
}

/** Turn personal recommendations on or off for this device. */
export function setPersonalOn(on: boolean): void {
    try {
        if (on) window.localStorage.removeItem(PERSONAL_STORAGE_KEY);
        else window.localStorage.setItem(PERSONAL_STORAGE_KEY, "0");
    } catch {
        /** Storage blocked: the switch holds for this page view only. */
    }
    announce();
}

/** A snapshot key of both controls (for `useSyncExternalStore`). */
export function controlsSnapshot(): string {
    return `${readKey(PERSONAL_STORAGE_KEY) ?? ""}|${readKey(HIDDEN_STORAGE_KEY) ?? ""}`;
}

/** Subscribe to control changes from this tab and others. */
export function subscribeControls(onChange: () => void): () => void {
    window.addEventListener("storage", onChange);
    window.addEventListener(RECS_CONTROLS_EVENT, onChange);
    return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener(RECS_CONTROLS_EVENT, onChange);
    };
}

/**
 * The tiny inline script of the no-flash step (§6.8): before first paint it marks `<html>` with
 * `data-recs="1"` when this browser keeps at least {@link NO_FLASH_MIN_VIEWS} viewed products, so CSS
 * shows a same-size skeleton in personal slots for at most 600 ms instead of the merchant's band
 * that the personal one may replace. Guarded: storage can throw, and the page works without it.
 */
export function noFlashScript(): string {
    return `try{var r=JSON.parse(localStorage.getItem(${JSON.stringify(RECENT_STORAGE_KEY)})||"[]");if(localStorage.getItem(${JSON.stringify(PERSONAL_STORAGE_KEY)})!=="0"&&Array.isArray(r)&&r.length>=${NO_FLASH_MIN_VIEWS})document.documentElement.setAttribute("data-recs","1")}catch(e){}`;
}

/**
 * Whether the stored recently viewed list would turn the no-flash step on (the script's rule,
 * testable). A device that switched personal recommendations off never reserves the slot.
 */
export function wantsNoFlash(raw: string | null | undefined, personal: string | null = null): boolean {
    return personalOn(personal) && parseRecent(raw).length >= NO_FLASH_MIN_VIEWS;
}
