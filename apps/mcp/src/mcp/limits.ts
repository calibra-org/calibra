/**
 * The in-process per-grant limits of `apps/mcp` (`docs/mcp.md` §7.5): at most N tool calls per
 * minute (sliding window) and M at once. One process serves a grant's requests in a deploy with one
 * replica; the API's per-grant and per-shop limiters are the authoritative ones.
 */

export interface GrantLimits {
    /** Take a slot for `grantId`; returns a release function, or `null` when over a limit. */
    acquire(grantId: number): (() => void) | null;
}

export interface GrantLimitOptions {
    callsPerMinute: number;
    concurrency: number;
    now?: () => number;
}

const WINDOW_MS = 60_000;

export function createGrantLimits(options: GrantLimitOptions): GrantLimits {
    const now = options.now ?? Date.now;
    const calls = new Map<number, number[]>();
    const running = new Map<number, number>();
    let sweepAt = now() + WINDOW_MS;

    const sweep = (at: number) => {
        if (at < sweepAt) return;
        sweepAt = at + WINDOW_MS;
        for (const [grant, stamps] of calls) {
            if (stamps.length === 0 || stamps[stamps.length - 1]! <= at - WINDOW_MS) calls.delete(grant);
        }
    };

    return {
        acquire(grantId) {
            const at = now();
            sweep(at);
            const recent = (calls.get(grantId) ?? []).filter((stamp) => stamp > at - WINDOW_MS);
            const inFlight = running.get(grantId) ?? 0;
            if (recent.length >= options.callsPerMinute || inFlight >= options.concurrency) {
                calls.set(grantId, recent);
                return null;
            }
            recent.push(at);
            calls.set(grantId, recent);
            running.set(grantId, inFlight + 1);
            let released = false;
            return () => {
                if (released) return;
                released = true;
                const left = (running.get(grantId) ?? 1) - 1;
                if (left <= 0) running.delete(grantId);
                else running.set(grantId, left);
            };
        },
    };
}
