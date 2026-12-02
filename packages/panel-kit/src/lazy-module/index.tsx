"use client";

import { type ComponentType, useEffect, useState } from "react";

/** Every export a loader resolved, so a later mount (a client navigation back) renders it at once. */
const loaded = new WeakMap<() => Promise<unknown>, unknown>();
/** Imports in flight (or settled) per loader, so every caller shares one request. */
const pending = new WeakMap<() => Promise<unknown>, Promise<unknown>>();

/**
 * Starts `load` once (later calls share the same promise) and records its export when it arrives.
 * A failed import is forgotten, so the next mount tries again. A no-op on the server.
 */
export function preloadModule<T>(load: () => Promise<T>): Promise<T> | undefined {
    if (typeof window === "undefined") return undefined;
    let promise = pending.get(load) as Promise<T> | undefined;
    if (promise === undefined) {
        promise = load().then((module) => {
            loaded.set(load, module);
            return module;
        });
        promise.catch(() => pending.delete(load));
        pending.set(load, promise);
    }
    return promise;
}

/**
 * Loads a heavy module's export (a chart, an editor) with a plain dynamic `import()` and returns
 * it once it has arrived, `undefined` until then: the caller renders its own placeholder of the
 * same size in the meantime.
 *
 * Unlike `next/dynamic` / `React.lazy`, nothing suspends. A suspended boundary that already showed
 * its fallback reveals the content no sooner than React's fallback throttle allows (about 300 ms),
 * which made every lazily loaded chart appear 300 ms after its data. Here the import starts while
 * the component first renders (hydration included, as `React.lazy` does; not after the commit,
 * which measured 60–100 ms later on the product editor), usually finishes while the data is still
 * in flight, and the component renders in the same commit as everything else.
 *
 * Pass a loader defined at module level (`const loadPlot = () => import("./plot").then((m) => m.Plot)`):
 * its identity keys the cache. A loader that fails leaves the placeholder in place.
 */
export function useLazyModule<T>(load: () => Promise<T>): T | undefined {
    const [value, setValue] = useState<T | undefined>(() => {
        if (!loaded.has(load)) void preloadModule(load)?.catch(() => undefined);
        return loaded.get(load) as T | undefined;
    });
    useEffect(() => {
        if (value !== undefined) return;
        let active = true;
        preloadModule(load)
            ?.then((module) => {
                /** A component is a function: wrap it so `setState` stores it instead of calling it. */
                if (active) setValue(() => module);
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, [load, value]);
    return value;
}

/** Options for {@link lazyComponent}. */
export interface LazyComponentOptions {
    /**
     * Start the import as soon as the defining module is evaluated in the browser, not when the
     * component first renders. For a part that is on screen by default but mounts only once its data
     * is in (a chart behind its query): the chunk then downloads beside the data instead of after it.
     */
    preload?: boolean;
}

/**
 * {@link useLazyModule} as a component: `lazyComponent(load, Placeholder)` is a drop-in for
 * `next/dynamic(load, { ssr: false, loading: Placeholder })` that never suspends. The placeholder
 * renders on the server and until the module arrives; it should hold the component's exact box.
 */
export function lazyComponent<P extends object>(
    load: () => Promise<ComponentType<P>>,
    Placeholder: ComponentType,
    options: LazyComponentOptions = {},
): ComponentType<P> {
    if (options.preload) void preloadModule(load)?.catch(() => undefined);
    function LazyComponent(props: P) {
        const Component = useLazyModule(load);
        // oxlint-disable-next-line react/static-components -- not created here: the loaded module's export, the same reference on every render
        return Component === undefined ? <Placeholder /> : <Component {...props} />;
    }
    return LazyComponent;
}
