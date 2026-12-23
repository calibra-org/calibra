"use client";

import { type ComponentType, useEffect, useSyncExternalStore } from "react";

/** A component whose code is fetched ahead of the tap that shows it. */
export interface OnDemand<P extends object> {
    /** Renders the component once its code is here (nothing until then), fetching it if nobody has. */
    Component: ComponentType<P>;
    /** Fetches the code. Safe to call often; a failed fetch is retried by the next call. */
    warm: () => void;
}

/**
 * Code on demand for layers that open on a tap, in place of `lazy` / `next/dynamic`. Those always
 * suspend on their first render, even when the code has already arrived, and React holds a suspended
 * tree back for 300 ms before showing it, so every first opening felt slow. This keeps the loaded
 * component and renders it in the same frame as the tap.
 */
export function onDemand<P extends object>(load: () => Promise<ComponentType<P>>): OnDemand<P> {
    let loaded: ComponentType<P> | null = null;
    let pending = false;
    const listeners = new Set<() => void>();
    const subscribe = (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    };
    const warm = () => {
        if (loaded || pending) return;
        pending = true;
        load()
            .then((component) => {
                loaded = component;
                for (const listener of listeners) listener();
            })
            .catch(() => undefined)
            .finally(() => {
                pending = false;
            });
    };

    function Component(props: P) {
        const Loaded = useSyncExternalStore(
            subscribe,
            () => loaded,
            () => null,
        );
        useEffect(warm, []);
        return Loaded ? <Loaded {...props} /> : null;
    }
    return { Component, warm };
}
