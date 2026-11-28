/** The slice of `window` {@link scheduleIdle} needs, injectable so tests can drive it. */
export interface IdleHost {
    requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
    setTimeout: (callback: () => void, ms: number) => number;
    clearTimeout: (handle: number) => void;
}

/** Longest the browser may defer the idle callback before running it anyway. */
export const IDLE_TIMEOUT_MS = 2000;

/** Fallback delay where `requestIdleCallback` is missing (Safari), long enough to clear first paint. */
export const IDLE_FALLBACK_MS = 1200;

/**
 * Run `callback` once the main thread is idle — `requestIdleCallback` (capped at
 * {@link IDLE_TIMEOUT_MS}) where available, else a plain {@link IDLE_FALLBACK_MS} timer. Returns a
 * cancel function for effect cleanup.
 */
export function scheduleIdle(callback: () => void, host: IdleHost = window as unknown as IdleHost): () => void {
    if (typeof host.requestIdleCallback === "function") {
        const handle = host.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS });
        return () => host.cancelIdleCallback?.(handle);
    }
    const handle = host.setTimeout(callback, IDLE_FALLBACK_MS);
    return () => host.clearTimeout(handle);
}
