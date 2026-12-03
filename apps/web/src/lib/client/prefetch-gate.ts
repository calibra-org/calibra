import { routes } from "#/lib/routes";
/**
 * The storefront's prefetch gate: every `ShopLink` asks it before it turns a full route prefetch on,
 * so a page full of links never floods the network or the server.
 *
 * - **Concurrency.** At most {@link GateOptions.maxInFlight} arms run at once. Next does not say when
 *   a prefetch it scheduled has finished, so a slot frees after {@link GateOptions.slotMs}.
 * - **Intent first, newest first.** Intents (hover, touch, focus) queue last-in-first-out, capped at
 *   {@link GateOptions.queueSize}: a newer intent pushes the oldest queued one out. Idle arms (the
 *   bottom nav and header links, `eager`) run only while no intent waits, one at a time, so a slot
 *   is always free for the shopper's next intent.
 * - **Once per href.** An href that armed is not armed again for {@link GateOptions.dedupeMs} (the
 *   router keeps a full prefetch that long: `staleTimes.static`).
 *
 * Pure apart from the injected clock and timer, so it is unit-tested without a browser.
 */

export type PrefetchLane = "intent" | "idle";

export interface GateOptions {
    /** Arms running at once. */
    maxInFlight: number;
    /** Of those, idle arms running at once: the rest stay free for intents. */
    maxIdleInFlight: number;
    /** How long an arm holds its slot. */
    slotMs: number;
    /** Intents kept waiting; the oldest is dropped beyond this. */
    queueSize: number;
    /** How long an armed href stays armed (no second prefetch for it). */
    dedupeMs: number;
    now: () => number;
    setTimer: (run: () => void, ms: number) => unknown;
}

export interface PrefetchGate {
    /**
     * Ask to arm `key` (`arm` turns the link's full prefetch on). Returns `false` when the key armed
     * recently, so the caller has nothing to wait for; otherwise `arm` runs now or once a slot frees.
     */
    request(key: string, arm: () => void, lane?: PrefetchLane): boolean;
    /** Drop a queued request (the pointer left before its turn, or the link unmounted). */
    cancel(key: string, arm: () => void): void;
    /** Whether `key` armed within the dedupe window. */
    armed(key: string): boolean;
    /** Forget what armed (the router dropped its cache, so every URL may arm again). Queued requests stay. */
    reset(): void;
}

export const GATE_DEFAULTS: GateOptions = {
    maxInFlight: 2,
    maxIdleInFlight: 1,
    slotMs: 1500,
    queueSize: 4,
    dedupeMs: 5 * 60_000,
    now: () => Date.now(),
    setTimer: (run, ms) => setTimeout(run, ms),
};

interface Waiting {
    key: string;
    arm: () => void;
    lane: PrefetchLane;
}

export function createPrefetchGate(options: Partial<GateOptions> = {}): PrefetchGate {
    const opts: GateOptions = { ...GATE_DEFAULTS, ...options };
    const armedAt = new Map<string, number>();
    const intents: Waiting[] = [];
    const idle: Waiting[] = [];
    let inFlight = 0;
    let idleInFlight = 0;

    const isArmed = (key: string): boolean => {
        const at = armedAt.get(key);
        if (at === undefined) return false;
        if (opts.now() - at < opts.dedupeMs) return true;
        armedAt.delete(key);
        return false;
    };

    const isQueued = (key: string): boolean => intents.some((w) => w.key === key) || idle.some((w) => w.key === key);

    const start = (waiting: Waiting): void => {
        const isIdle = waiting.lane === "idle";
        inFlight += 1;
        if (isIdle) idleInFlight += 1;
        armedAt.set(waiting.key, opts.now());
        opts.setTimer(() => {
            inFlight -= 1;
            if (isIdle) idleInFlight -= 1;
            pump();
        }, opts.slotMs);
        waiting.arm();
    };

    const next = (): Waiting | undefined => {
        const intent = intents.pop();
        if (intent) return intent;
        return idleInFlight < opts.maxIdleInFlight ? idle.shift() : undefined;
    };

    const pump = (): void => {
        while (inFlight < opts.maxInFlight) {
            const waiting = next();
            if (!waiting) return;
            if (isArmed(waiting.key)) continue;
            start(waiting);
        }
    };

    const remove = (list: Waiting[], key: string, arm?: () => void): void => {
        for (let i = list.length - 1; i >= 0; i -= 1) {
            const item = list[i];
            if (item && item.key === key && (arm === undefined || item.arm === arm)) list.splice(i, 1);
        }
    };

    return {
        request(key, arm, lane = "intent") {
            if (isArmed(key)) return false;
            if (lane === "intent") {
                /** An intent for a link already waiting in the idle lane jumps ahead of it. */
                remove(idle, key);
                remove(intents, key);
                intents.push({ key, arm, lane });
                while (intents.length > opts.queueSize) intents.shift();
            } else if (!isQueued(key)) {
                idle.push({ key, arm, lane });
            }
            pump();
            return true;
        },
        cancel(key, arm) {
            remove(intents, key, arm);
            remove(idle, key, arm);
        },
        armed: isArmed,
        reset() {
            armedAt.clear();
        },
    };
}

/** Network and device hints (`navigator.connection`, `navigator.deviceMemory`), all optional. */
export interface NetworkHints {
    saveData?: boolean;
    effectiveType?: string;
    deviceMemory?: number;
}

/**
 * A constrained visitor: Save-Data on, a 3g-or-slower effective connection, or a device with 2 GB of
 * memory or less. There, eager and viewport prefetches fall back to intent, and intent arms only on
 * touch or focus (never on a passing hover).
 */
export function isConstrained(hints: NetworkHints): boolean {
    if (hints.saveData === true) return true;
    if (hints.effectiveType === "slow-2g" || hints.effectiveType === "2g" || hints.effectiveType === "3g") return true;
    return typeof hints.deviceMemory === "number" && hints.deviceMemory <= 2;
}

/** Paths that are never prefetched: personal or live pages, and the Composer editor. */
const NEVER_PREFETCH = [routes.cart, routes.checkout.start, routes.account.overview, routes.login, routes.editor].map((route) =>
    route.generate(),
);

/** The pathname of a link target (a string href or a `{ pathname }` object), or `null` when it is not internal. */
export function internalPathname(href: string | { pathname?: string | null }): string | null {
    if (typeof href !== "string") return typeof href.pathname === "string" ? href.pathname : null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) return null;
    if (href.startsWith("#") || href.startsWith("?")) return null;
    const end = href.search(/[?#]/);
    return end === -1 ? href : href.slice(0, end);
}

/**
 * Whether a link may ever prefetch. Never for external targets, hash or query-only links, the
 * live/personal routes ({@link NEVER_PREFETCH} and everything under them), or Composer frame links
 * (`_cmp`: the canvas must never render a shopper page from cache).
 */
export function mayPrefetch(href: string | { pathname?: string | null; query?: unknown }): boolean {
    const pathname = internalPathname(href);
    if (pathname === null) return false;
    const query = typeof href === "string" ? href.slice(pathname.length) : JSON.stringify(href.query ?? "");
    if (query.includes("_cmp")) return false;
    return !NEVER_PREFETCH.some((root) => pathname === root || pathname.startsWith(`${root}/`));
}
