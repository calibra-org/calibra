import { classifyTrafficSource } from "#/lib/audience/traffic-source";
import { classifyVisitor, isBotUserAgent, isPrefetchRequest } from "#/lib/audience/user-agent";
import { isSalesInvoicePath } from "#/lib/sales-invoice/request";

/**
 * Turn one beacon from the shop's pages into the API's visit payload (`POST /storefront/visits`),
 * or decide to drop it. Pure: the route handler passes the parsed body and a header getter, so the
 * whole decision is unit-tested without a request.
 */

/** The shop-domain visitor cookie (random, httpOnly, first-party; see apps/api AGENTS.md "Audience analytics"). */
export const VISITOR_COOKIE = "raayti_vid";

/** 13 months, the usual ceiling for an audience-measurement cookie. */
export const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 395;

/** What the beacon posts: short keys keep the request tiny. */
export interface BeaconBody {
    /** `location.pathname + location.search` of the page. */
    p?: unknown;
    /** `document.referrer`, only on a full page load (client navigations send `""`). */
    r?: unknown;
    /** `screen.width` in CSS px. */
    w?: unknown;
    /** `navigator.maxTouchPoints`. */
    t?: unknown;
    /** `navigator.webdriver` — automation. */
    wd?: unknown;
}

export interface VisitPayload {
    visitor_id: string;
    path: string;
    source: "direct" | "search" | "social" | "marketplace" | "campaign" | "referral";
    source_name?: string;
    utm_campaign?: string;
    device: "mobile" | "tablet" | "desktop";
    os: "android" | "ios" | "windows" | "macos" | "linux" | "other";
    browser: "chrome" | "safari" | "firefox" | "edge" | "samsung" | "opera" | "other";
    screen_width?: number;
    language?: string;
    order_key?: string;
    user_agent: string;
}

export type VisitDecision = { kind: "record"; payload: VisitPayload } | { kind: "drop"; reason: string };

/** A visitor id we minted earlier: 22 base64url chars (128 random bits). */
export function isVisitorId(value: string | null | undefined): value is string {
    return typeof value === "string" && /^[A-Za-z0-9_-]{22}$/.test(value);
}

/** A fresh visitor id: 128 random bits, base64url. Carries nothing about the visitor. */
export function newVisitorId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Whether the visitor asked not to be tracked (`Sec-GPC: 1` or `DNT: 1`). Such a visit is still
 * counted, but its cookie lives only for the browser session: no long-lived identifier, so it is
 * never recognised as returning across browser sessions.
 */
export function prefersNoTracking(get: (name: string) => string | null): boolean {
    return get("sec-gpc")?.trim() === "1" || get("dnt")?.trim() === "1";
}

const finiteNumber = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * Decide what to do with a beacon. Drops: speculative loads (prefetch / prerender), bots and
 * automation (UA, `navigator.webdriver`), malformed bodies, and a sales invoice's payable link (its
 * path holds a secret). Records: the classified visit with
 * the query string split off — UTM tags feed the source, `order_key` on the success page links the
 * order — and nothing else from the URL.
 */
export function buildVisit(input: {
    body: BeaconBody;
    get: (name: string) => string | null;
    visitorId: string;
    shopHost: string | null;
}): VisitDecision {
    const { body, get } = input;
    if (isPrefetchRequest(get)) return { kind: "drop", reason: "prefetch" };
    const userAgent = get("user-agent") ?? "";
    if (isBotUserAgent(userAgent)) return { kind: "drop", reason: "bot" };
    if (body.wd === true) return { kind: "drop", reason: "automation" };
    if (typeof body.p !== "string" || !body.p.startsWith("/") || body.p.length > 2048) {
        return { kind: "drop", reason: "invalid" };
    }

    const [pathname = "/", search = ""] = body.p.split("?", 2);
    if (isSalesInvoicePath(pathname)) return { kind: "drop", reason: "private" };
    const params = new URLSearchParams(search.split("#")[0]);
    const referrer = typeof body.r === "string" ? body.r.slice(0, 2048) : "";
    const traffic = classifyTrafficSource({ referrer, search, shopHost: input.shopHost });
    const visitor = classifyVisitor({
        userAgent,
        chUa: get("sec-ch-ua"),
        chMobile: get("sec-ch-ua-mobile"),
        chPlatform: get("sec-ch-ua-platform"),
        touchPoints: finiteNumber(body.t),
    });
    const width = finiteNumber(body.w);
    const orderKey = params.get("order_key");
    const isSuccess = /^(\/en)?\/checkout\/success\/?$/.test(pathname);

    const payload: VisitPayload = {
        visitor_id: input.visitorId,
        path: pathname.split("#")[0] || "/",
        source: traffic.source,
        device: visitor.device,
        os: visitor.os,
        browser: visitor.browser,
        user_agent: userAgent.slice(0, 1024),
    };
    if (traffic.sourceName) payload.source_name = traffic.sourceName;
    if (traffic.campaign) payload.utm_campaign = traffic.campaign;
    if (width !== null && width >= 1 && width <= 20000) payload.screen_width = Math.round(width);
    const language = get("accept-language")?.slice(0, 35).trim();
    if (language) payload.language = language;
    if (isSuccess && orderKey && /^[A-Za-z0-9]{8,64}$/.test(orderKey)) payload.order_key = orderKey;
    return { kind: "record", payload };
}

/** What a vitals beacon (`k: "v"`, `lib/audience/vitals.ts`) posts. */
export interface VitalsBeaconInput {
    k?: unknown;
    /** Queued metrics. */
    m?: unknown;
    /** `navigator.maxTouchPoints`. */
    t?: unknown;
    /** `navigator.webdriver`. */
    wd?: unknown;
    /** `navigator.connection.effectiveType`. */
    c?: unknown;
}

export interface VitalsPayload {
    visitor_id: string;
    device: "mobile" | "tablet" | "desktop";
    connection?: "slow-2g" | "2g" | "3g" | "4g";
    user_agent: string;
    metrics: Array<{ name: VitalName; value: number; id: string; path: string; nav?: VitalNav; target?: string }>;
}

export type VitalsDecision = { kind: "record"; payload: VitalsPayload } | { kind: "drop"; reason: string };

type VitalName = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";
type VitalNav = "navigate" | "reload" | "back-forward" | "back-forward-cache" | "prerender" | "restore" | "soft-navigation";

const VITAL_NAMES = new Set<string>(["LCP", "INP", "CLS", "FCP", "TTFB"]);
const VITAL_NAVS = new Set<string>([
    "navigate",
    "reload",
    "back-forward",
    "back-forward-cache",
    "prerender",
    "restore",
    "soft-navigation",
]);
const CONNECTIONS = new Set<string>(["slow-2g", "2g", "3g", "4g"]);

/**
 * Whether a beacon body is a vitals batch (`k: "v"`) rather than a pageview. Pageviews carry no
 * `k`, so every beacon sent before vitals existed still reads as a pageview.
 */
export function isVitalsBeacon(body: unknown): body is VitalsBeaconInput {
    return typeof body === "object" && body !== null && (body as { k?: unknown }).k === "v";
}

/**
 * Decide what to do with a vitals batch: the same drops as a pageview (speculative loads, bots,
 * automation), then keep only well-formed metrics (known name, finite non-negative value, the
 * library's id shape, a site path), at most 20, with the device classified the same way as visits.
 * The query string of each path is dropped here already.
 */
export function buildVitals(input: {
    body: VitalsBeaconInput;
    get: (name: string) => string | null;
    visitorId: string;
}): VitalsDecision {
    const { body, get } = input;
    if (isPrefetchRequest(get)) return { kind: "drop", reason: "prefetch" };
    const userAgent = get("user-agent") ?? "";
    if (isBotUserAgent(userAgent)) return { kind: "drop", reason: "bot" };
    if (body.wd === true) return { kind: "drop", reason: "automation" };
    if (!Array.isArray(body.m)) return { kind: "drop", reason: "invalid" };

    const metrics: VitalsPayload["metrics"] = [];
    for (const raw of body.m.slice(0, 20) as Array<Record<string, unknown>>) {
        if (typeof raw !== "object" || raw === null) continue;
        const { n, v, id, p, nav, t } = raw;
        if (typeof n !== "string" || !VITAL_NAMES.has(n)) continue;
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0) continue;
        if (typeof id !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(id)) continue;
        if (typeof p !== "string" || !p.startsWith("/") || p.length > 2048) continue;
        const path = p.split(/[?#]/)[0] || "/";
        if (isSalesInvoicePath(path)) continue;
        const metric: VitalsPayload["metrics"][number] = { name: n as VitalName, value: v, id, path };
        if (typeof nav === "string" && VITAL_NAVS.has(nav)) metric.nav = nav as VitalNav;
        if (typeof t === "string" && t.trim()) metric.target = t.trim().slice(0, 160);
        metrics.push(metric);
    }
    if (metrics.length === 0) return { kind: "drop", reason: "invalid" };

    const visitor = classifyVisitor({
        userAgent,
        chUa: get("sec-ch-ua"),
        chMobile: get("sec-ch-ua-mobile"),
        chPlatform: get("sec-ch-ua-platform"),
        touchPoints: finiteNumber(body.t),
    });
    const payload: VitalsPayload = {
        visitor_id: input.visitorId,
        device: visitor.device,
        user_agent: userAgent.slice(0, 1024),
        metrics,
    };
    if (typeof body.c === "string" && CONNECTIONS.has(body.c)) payload.connection = body.c as VitalsPayload["connection"];
    return { kind: "record", payload };
}
