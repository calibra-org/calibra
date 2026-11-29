/**
 * Rolling per-minute request statistics for the console's Infrastructure section: a fixed ring of
 * 60 one-minute slots, each holding a request count, a 5xx count and a latency histogram on the
 * same buckets as `http_request_duration_seconds`. Recording is O(buckets) with no allocation, so
 * the hot path pays a few integer increments per request.
 *
 * Unlike the Prometheus registry (cumulative, per route) this answers "the last N minutes across
 * every route" directly — request rate, p95 latency and error rate — without parsing `/metrics`.
 * It lives in the api process only; the sampler (also in the api) persists one point per minute.
 */

/** Upper bounds (seconds) — kept identical to `HTTP_LATENCY_BUCKETS` in `domain_metrics`. */
export const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] as const;

const SLOTS = 60;

interface Slot {
    minute: number;
    count: number;
    errors: number;
    buckets: number[];
}

function emptySlot(minute: number): Slot {
    return { minute, count: 0, errors: 0, buckets: Array.from({ length: LATENCY_BUCKETS.length + 1 }, () => 0) };
}

const ring: Slot[] = Array.from({ length: SLOTS }, () => emptySlot(-1));

/** Wall-clock minute index; injectable so specs can pin time. */
let clock = () => Date.now();

function slotFor(minute: number): Slot {
    const slot = ring[minute % SLOTS];
    if (slot.minute !== minute) {
        slot.minute = minute;
        slot.count = 0;
        slot.errors = 0;
        slot.buckets.fill(0);
    }
    return slot;
}

/** Record one finished request. Called from `recordHttpRequest`. */
export function recordRequestWindow(status: number, durationSeconds: number): void {
    const slot = slotFor(Math.floor(clock() / 60_000));
    slot.count += 1;
    if (status >= 500) slot.errors += 1;
    let index = LATENCY_BUCKETS.findIndex((bound) => durationSeconds <= bound);
    if (index === -1) index = LATENCY_BUCKETS.length;
    slot.buckets[index] += 1;
}

export interface RequestStats {
    /** Window length in minutes the figures cover. */
    window_minutes: number;
    requests: number;
    /** Requests per second averaged over the window. */
    rate_per_sec: number;
    /** 95th-percentile latency in milliseconds (bucket upper bound), null without traffic. */
    p95_ms: number | null;
    /** Share of 5xx responses, 0–1, null without traffic. */
    error_rate: number | null;
}

/**
 * Aggregate the last `minutes` COMPLETE minutes (the current, still-filling minute is excluded so a
 * sample taken at :05 doesn't report a 5-second minute as a rate). `includeCurrent` adds it for the
 * live snapshot where freshness matters more than a full minute.
 */
export function requestStats(minutes = 5, includeCurrent = false): RequestStats {
    const now = Math.floor(clock() / 60_000);
    const first = includeCurrent ? now - minutes + 1 : now - minutes;
    const last = includeCurrent ? now : now - 1;
    let requests = 0;
    let errors = 0;
    const buckets = Array.from({ length: LATENCY_BUCKETS.length + 1 }, () => 0);
    for (let minute = first; minute <= last; minute++) {
        const slot = ring[((minute % SLOTS) + SLOTS) % SLOTS];
        if (slot.minute !== minute) continue;
        requests += slot.count;
        errors += slot.errors;
        for (let i = 0; i < buckets.length; i++) buckets[i] += slot.buckets[i];
    }
    const seconds = includeCurrent ? (minutes - 1) * 60 + ((clock() / 1000) % 60) : minutes * 60;
    return {
        window_minutes: minutes,
        requests,
        rate_per_sec: seconds > 0 ? requests / seconds : 0,
        p95_ms: requests > 0 ? percentileMs(buckets, requests, 0.95) : null,
        error_rate: requests > 0 ? errors / requests : null,
    };
}

function percentileMs(buckets: number[], total: number, q: number): number {
    const target = Math.ceil(total * q);
    let seen = 0;
    for (let i = 0; i < buckets.length; i++) {
        seen += buckets[i];
        if (seen >= target) {
            const bound = i < LATENCY_BUCKETS.length ? LATENCY_BUCKETS[i] : LATENCY_BUCKETS[LATENCY_BUCKETS.length - 1] * 2;
            return Math.round(bound * 1000);
        }
    }
    return Math.round(LATENCY_BUCKETS[LATENCY_BUCKETS.length - 1] * 2000);
}

/** Test seam: pin the clock and/or wipe the ring. */
export function resetRequestWindow(now?: () => number): void {
    clock = now ?? (() => Date.now());
    for (const slot of ring) {
        slot.minute = -1;
        slot.count = 0;
        slot.errors = 0;
        slot.buckets.fill(0);
    }
}
