import { shopStorageKey } from "#/lib/shop/shop-storage";

/**
 * The new-ticket draft (`docs/support.md` §2 step 11): the description, the intent, the chosen topic
 * and the emergency switch survive leaving the page, a reload or a crash, per shop (`shopStorageKey`: one shop's draft never
 * opens in another). Attachments and linked records are not kept: an upload is pending on the
 * server for a day at most, and a record link comes from where the sheet was opened.
 */

const BASE = "raayti-admin:support-draft";

export interface SupportDraft {
    body: string;
    intent: string | null;
    topic: string | null;
    emergency: boolean;
    savedAt: string;
}

function storage(): Storage | null {
    try {
        return typeof window === "undefined" ? null : window.localStorage;
    } catch {
        return null;
    }
}

export function readSupportDraft(shop: string): SupportDraft | null {
    const raw = storage()?.getItem(shopStorageKey(BASE, shop));
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<SupportDraft>;
        if (typeof parsed.body !== "string") return null;
        return {
            body: parsed.body,
            intent: typeof parsed.intent === "string" ? parsed.intent : null,
            topic: typeof parsed.topic === "string" ? parsed.topic : null,
            emergency: parsed.emergency === true,
            savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date(0).toISOString(),
        };
    } catch {
        return null;
    }
}

/** Saves the draft, or clears it when there is nothing worth keeping. */
export function writeSupportDraft(shop: string, draft: Omit<SupportDraft, "savedAt">): void {
    const store = storage();
    if (store === null) return;
    const key = shopStorageKey(BASE, shop);
    try {
        if (draft.body.trim().length === 0) store.removeItem(key);
        else store.setItem(key, JSON.stringify({ ...draft, savedAt: new Date().toISOString() }));
    } catch {
        /** A full or blocked storage only loses the draft, never the form. */
    }
}

export function clearSupportDraft(shop: string): void {
    try {
        storage()?.removeItem(shopStorageKey(BASE, shop));
    } catch {
        /** Nothing to clear when storage is blocked. */
    }
}
