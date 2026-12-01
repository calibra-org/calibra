import type { MetricWithAttribution } from "web-vitals/attribution";

/**
 * Real-user Web Vitals for the Audience report's Speed card (client side). Measures LCP, INP, CLS,
 * FCP and TTFB with `web-vitals` (attribution build, soft navigations on where the browser supports
 * them), queues each report, and sends the queue in one `sendBeacon` to the shop's own collector
 * (`/api/visit`, kind `v`) when the page is hidden. The library is loaded after the page is idle and
 * only then: it never competes with the first render.
 *
 * Only the metric, its value, its per-view id, the page path and a CSS selector of the element
 * behind it leave the browser. Sampling (busy shops keep one visitor in four) is the API's call.
 */

/** One queued metric: short keys keep the beacon small. */
export interface VitalEntry {
    /** Metric name. */
    n: "LCP" | "INP" | "CLS" | "FCP" | "TTFB";
    /** Value: milliseconds, CLS a unitless score. */
    v: number;
    /** `web-vitals`' per-view metric id (a re-report of the same view replaces the stored value). */
    id: string;
    /** Path of the page view the value belongs to (no query). */
    p: string;
    /** Navigation type. */
    nav?: string;
    /** Selector of the element behind the value (LCP element, INP target, CLS source). */
    t?: string;
}

/** What `/api/visit` receives for kind `v`. */
export interface VitalsBeaconBody {
    k: "v";
    m: VitalEntry[];
    /** `navigator.maxTouchPoints` (device class on the server). */
    t: number;
    /** `navigator.webdriver` — automation is dropped. */
    wd: boolean;
    /** `navigator.connection.effectiveType` where the browser has it. */
    c?: string;
}

/** The API takes at most 20 metrics per batch. */
export const MAX_BATCH = 20;

/** A metric's selector-ish target from its attribution, if it has one. */
function targetOf(metric: MetricWithAttribution): string | undefined {
    switch (metric.name) {
        case "LCP":
            return metric.attribution.target;
        case "INP":
            return metric.attribution.interactionTarget;
        case "CLS":
            return metric.attribution.largestShiftTarget;
        default:
            return undefined;
    }
}

/** The path a metric belongs to: its navigation's URL (hard or soft), else the current page. */
export function pathOf(navigationURL: string | undefined, fallback: string): string {
    if (!navigationURL) return fallback;
    try {
        return new URL(navigationURL).pathname || "/";
    } catch {
        return fallback;
    }
}

/**
 * Whether a report is worth sending. A soft navigation's TTFB is always 0 (no request went to the
 * server), so it would only drag the server-response percentile down.
 */
export function shouldQueue(metric: Pick<MetricWithAttribution, "name" | "navigationType">): boolean {
    return !(metric.name === "TTFB" && metric.navigationType === "soft-navigation");
}

/** A metric as queued: values rounded (ms whole, CLS 4 places), target cut to 160 chars. */
export function toEntry(metric: MetricWithAttribution, fallbackPath: string): VitalEntry {
    const entry: VitalEntry = {
        n: metric.name,
        v: metric.name === "CLS" ? Math.round(metric.value * 10_000) / 10_000 : Math.round(metric.value),
        id: metric.id,
        p: pathOf(metric.navigationURL, fallbackPath),
        nav: metric.navigationType,
    };
    const target = targetOf(metric)?.slice(0, 160);
    if (target) entry.t = target;
    return entry;
}

/**
 * The queue: the latest report per metric id (CLS and INP report again when they grow after the
 * page was shown again), drained in batches of {@link MAX_BATCH}.
 */
export class VitalsQueue {
    private entries = new Map<string, VitalEntry>();

    add(entry: VitalEntry): void {
        this.entries.set(entry.id, entry);
    }

    get size(): number {
        return this.entries.size;
    }

    /** Take everything queued, in batches. */
    drain(): VitalEntry[][] {
        const all = [...this.entries.values()];
        this.entries.clear();
        const batches: VitalEntry[][] = [];
        for (let i = 0; i < all.length; i += MAX_BATCH) batches.push(all.slice(i, i + MAX_BATCH));
        return batches;
    }
}

function send(endpoint: string, body: VitalsBeaconBody): void {
    const json = JSON.stringify(body);
    const blob = new Blob([json], { type: "application/json" });
    if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(endpoint, blob)) return;
    void fetch(endpoint, {
        method: "POST",
        body: json,
        headers: { "content-type": "application/json" },
        keepalive: true,
        credentials: "same-origin",
    }).catch(() => undefined);
}

let started = false;

/**
 * Start measuring once per document (later calls are no-ops, so Strict Mode's double mount and a
 * remounted layout never register twice). Returns nothing to clean up: the listeners live as long
 * as the page.
 */
export function startVitals(endpoint = "/api/visit"): void {
    if (started || typeof window === "undefined") return;
    started = true;
    const queue = new VitalsQueue();
    const connection = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType;

    const flush = () => {
        if (queue.size === 0) return;
        for (const batch of queue.drain()) {
            const body: VitalsBeaconBody = {
                k: "v",
                m: batch,
                t: navigator.maxTouchPoints ?? 0,
                wd: navigator.webdriver === true,
            };
            if (connection) body.c = connection;
            send(endpoint, body);
        }
    };

    void import("web-vitals/attribution")
        .then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
            const report = (metric: MetricWithAttribution) => {
                if (shouldQueue(metric)) queue.add(toEntry(metric, window.location.pathname));
            };
            const opts = { reportSoftNavs: true };
            onLCP(report, opts);
            onINP(report, opts);
            onCLS(report, opts);
            onFCP(report, opts);
            onTTFB(report, opts);
            /** Registered after the library's own (window, capture) listener, so the final CLS / INP are queued first. */
            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState === "hidden") flush();
            });
            window.addEventListener("pagehide", flush);
        })
        .catch(() => undefined);
}
