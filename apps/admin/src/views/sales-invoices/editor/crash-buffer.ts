"use client";

import { del, get, set } from "idb-keyval";
import { useCallback, useEffect, useRef } from "react";

import type { InvoiceFormState } from "./sales-invoice-form";

/**
 * The editor's local crash buffer (`docs/invoices.md` §6.3): nothing autosaves to the server, so the
 * form is written to IndexedDB while it has unsaved changes and offered back when the page reopens.
 * One slot per shop for a new document, one per stored document.
 */
export interface CrashBufferEntry {
    v: 1;
    /** The document's `client_ref`: a recovered new document saves under the same one, so it can never double. */
    clientRef: string;
    /** The version the edits started from; `null` for a document never saved. */
    version: number | null;
    at: number;
    form: InvoiceFormState;
}

export interface CrashBufferStore {
    get: (key: string) => Promise<unknown>;
    set: (key: string, value: CrashBufferEntry) => Promise<void>;
    del: (key: string) => Promise<void>;
}

export const IDB_STORE: CrashBufferStore = {
    get: (key) => get(key),
    set: (key, value) => set(key, value),
    del: (key) => del(key),
};

const THROTTLE_MS = 400;
/** An abandoned call from last month is not worth offering back. */
const MAX_AGE_MS = 7 * 24 * 60 * 60_000;

export function crashBufferKey(shop: string, id: number | null): string {
    return `raayti:sales-invoice:${shop}:${id ?? "new"}`;
}

/** A stored value, if it is a well-formed, recent entry for `version`. */
export function readCrashBuffer(value: unknown, version: number | null, now = Date.now()): CrashBufferEntry | null {
    if (typeof value !== "object" || value === null) return null;
    const entry = value as Partial<CrashBufferEntry>;
    if (entry.v !== 1 || typeof entry.clientRef !== "string" || typeof entry.at !== "number") return null;
    if (entry.version !== version || now - entry.at > MAX_AGE_MS) return null;
    const form = entry.form;
    if (typeof form !== "object" || form === null || !Array.isArray(form.lines) || typeof form.buyer !== "object") return null;
    return entry as CrashBufferEntry;
}

export interface UseCrashBufferOptions {
    storageKey: string;
    clientRef: string;
    version: number | null;
    form: InvoiceFormState;
    dirty: boolean;
    /** Off for a read-only document. */
    enabled: boolean;
    /** The buffered form, once, when the page opens over unsaved work. */
    onRecover: (entry: CrashBufferEntry) => void;
    store?: CrashBufferStore;
}

/** Keeps the crash buffer in step with the form; answers `clear`, called after a successful save. */
export function useCrashBuffer(options: UseCrashBufferOptions): { clear: () => Promise<void> } {
    const { storageKey, clientRef, version, form, dirty, enabled, store = IDB_STORE } = options;
    const latest = useRef(options);
    useEffect(() => {
        latest.current = options;
    });
    /** Nothing is written before the stored entry was read, so an opening page never erases it. */
    const ready = useRef(false);

    useEffect(() => {
        if (!enabled) return;
        let gone = false;
        void store
            .get(storageKey)
            .then((value) => {
                if (gone) return;
                const entry = readCrashBuffer(value, latest.current.version);
                if (entry !== null && !latest.current.dirty) latest.current.onRecover(entry);
            })
            .catch(() => undefined)
            .finally(() => {
                if (!gone) ready.current = true;
            });
        return () => {
            gone = true;
        };
    }, [enabled, storageKey, store]);

    const wasDirty = useRef(false);
    useEffect(() => {
        if (!enabled) return;
        if (!dirty) {
            /** The member undid their own changes: there is nothing left to recover. */
            if (wasDirty.current && ready.current) void store.del(storageKey).catch(() => undefined);
            wasDirty.current = false;
            return;
        }
        wasDirty.current = true;
        const write = () => {
            if (!ready.current) return;
            void store.set(storageKey, { v: 1, clientRef, version, at: Date.now(), form }).catch(() => undefined);
        };
        const timer = setTimeout(write, THROTTLE_MS);
        window.addEventListener("pagehide", write);
        return () => {
            clearTimeout(timer);
            window.removeEventListener("pagehide", write);
        };
    }, [enabled, dirty, form, storageKey, clientRef, version, store]);

    const clear = useCallback(async () => {
        wasDirty.current = false;
        await store.del(storageKey).catch(() => undefined);
    }, [storageKey, store]);
    return { clear };
}
