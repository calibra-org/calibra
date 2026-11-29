"use client";

import { useSyncExternalStore } from "react";

import { type RemainingTime, remainingTime } from "./countdown";

/**
 * One shared 1-second clock for the whole page: every countdown subscribes to the same interval,
 * which runs only while at least one is mounted.
 */
const listeners = new Set<() => void>();
let now = 0;
let interval: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (interval === null) {
        now = Date.now();
        interval = setInterval(() => {
            now = Date.now();
            for (const notify of listeners) notify();
        }, 1000);
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && interval !== null) {
            clearInterval(interval);
            interval = null;
        }
    };
}

function getSnapshot(): number {
    return now || Date.now();
}

function getServerSnapshot(): null {
    return null;
}

/**
 * The current time from the shared clock, or `fallback` during SSR and hydration (so the server's
 * markup and the first client render agree). Pass the server's `Date.now()` as `fallback` to render
 * the real remaining time on the server; `null` renders a same-width placeholder until mounted.
 */
export function useNow(fallback: number | null = null): number | null {
    const live = useSyncExternalStore<number | null>(subscribe, getSnapshot, getServerSnapshot);
    return live ?? fallback;
}

/**
 * Time left until `endsAt`, ticking once a second. `state` is `"pending"` before the clock is known
 * (render a placeholder), `"running"` with `time`, or `"expired"`.
 */
export function useCountdown(
    endsAt: string | number | null | undefined,
    serverNow: number | null = null,
): { state: "pending" } | { state: "running"; time: RemainingTime } | { state: "expired" } {
    const current = useNow(serverNow);
    if (current === null) return { state: "pending" };
    const time = remainingTime(endsAt, current);
    return time === null ? { state: "expired" } : { state: "running", time };
}
