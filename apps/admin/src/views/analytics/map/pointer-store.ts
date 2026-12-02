"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

export interface PointerPosition {
    x: number;
    y: number;
}

export interface PointerStore {
    /** Latest committed position (`null` until the first frame after a move). */
    get: () => PointerPosition | null;
    /** Queue a position; listeners hear about it at most once per animation frame. */
    set: (x: number, y: number) => void;
    subscribe: (listener: () => void) => () => void;
    /** Drop any queued frame (unmount). */
    dispose: () => void;
}

interface FrameScheduler {
    request: (callback: () => void) => number;
    cancel: (handle: number) => void;
}

const browserFrames: FrameScheduler = {
    request: (callback) => window.requestAnimationFrame(callback),
    cancel: (handle) => window.cancelAnimationFrame(handle),
};

/**
 * Pointer position for a map tooltip, kept outside React state. Raw `pointermove` fires at
 * 60–240 Hz; holding it in the map view's state re-rendered the whole view (KPI tiles, 31 animated
 * paths, the province list) per event. Here every move only overwrites a pending value and the
 * subscribers — just the tooltip — are notified once per frame with the newest position.
 */
export function createPointerStore(frames: FrameScheduler = browserFrames): PointerStore {
    let current: PointerPosition | null = null;
    let pending: PointerPosition | null = null;
    let handle: number | null = null;
    const listeners = new Set<() => void>();

    const flush = () => {
        handle = null;
        if (pending === null) return;
        current = pending;
        pending = null;
        for (const listener of listeners) listener();
    };

    return {
        get: () => current,
        set: (x, y) => {
            pending = { x, y };
            if (handle === null) handle = frames.request(flush);
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        dispose: () => {
            if (handle !== null) frames.cancel(handle);
            handle = null;
            pending = null;
        },
    };
}

/** One store per mounted map view, disposed (pending frame cancelled) on unmount. */
export function usePointerStore(): PointerStore {
    const [store] = useState(() => createPointerStore());
    useEffect(() => () => store.dispose(), [store]);
    return store;
}

const serverSnapshot = () => null;

/** Subscribe a component (the tooltip) to the frame-coalesced pointer position. */
export function usePointerPosition(store: PointerStore): PointerPosition | null {
    return useSyncExternalStore(store.subscribe, store.get, serverSnapshot);
}
