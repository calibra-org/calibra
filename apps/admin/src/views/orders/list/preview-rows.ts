"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { AdminOrder } from "#/lib/types";

/**
 * The orders list's current page of rows, shared with the order preview sheet.
 *
 * The preview is a stacked `?sheets=` layer hosted at the layout level, so it can't receive the list's
 * rows as props. The list publishes them here; the preview reads them for two things: an instant
 * placeholder (the list row) while the full order loads, and the prev / next neighbours. When the
 * preview is opened from a deep link with no list on screen, the store is empty and prev / next simply
 * disable.
 */
let rows: readonly AdminOrder[] = [];
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function setRows(next: readonly AdminOrder[]): void {
    if (next === rows) return;
    rows = next;
    for (const listener of listeners) listener();
}

const EMPTY: readonly AdminOrder[] = [];

/** Publish the list's visible rows while the list is mounted. */
export function usePublishOrderPreviewRows(next: readonly AdminOrder[]): void {
    useEffect(() => {
        setRows(next);
    }, [next]);
    useEffect(() => () => setRows(EMPTY), []);
}

/** The most recently published list rows (empty when no list is mounted). */
export function useOrderPreviewRows(): readonly AdminOrder[] {
    return useSyncExternalStore(
        subscribe,
        () => rows,
        () => EMPTY,
    );
}
