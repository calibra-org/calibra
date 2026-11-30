"use client";

import { useSyncExternalStore } from "react";

/**
 * The outline's drag in progress, which the canvas mirrors (it dims the section and draws where it
 * would land). Kept out of the editor-UI context on purpose: it changes on every row the pointer
 * crosses, and only the canvas's drop line reads it, so nothing else re-renders during a drag.
 * `index` is in the zone's order without the dragged section.
 */
export interface OutlineDrop {
    id: string;
    zone: string;
    index: number;
}

let current: OutlineDrop | null = null;
const listeners = new Set<() => void>();

export function setOutlineDrop(next: OutlineDrop | null): void {
    if (current === next) return;
    if (current && next && current.id === next.id && current.zone === next.zone && current.index === next.index) return;
    current = next;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

const read = () => current;

export function useOutlineDrop(): OutlineDrop | null {
    return useSyncExternalStore(subscribe, read, read);
}
