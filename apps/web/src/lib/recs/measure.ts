/**
 * Recommendation measurement in the browser (`docs/recommendations-reference.md`). One small
 * queue per page view: the experiment arm the personal response reported, one impression per
 * personal widget shown (viewable once at least half of it was on screen for a second), clicks on
 * recommended items and the page view's adds to cart. Clicks go at once (the page is about to
 * change); everything else rides one beacon when the page is hidden. All of it goes to the shop's own
 * collector (`/api/visit`, kind `r`), never anywhere else, and never through a URL parameter.
 *
 * A click is remembered for the tab (`sessionStorage`), so an add to cart of that product later in
 * the visit is reported as an add that followed a recommendation.
 */

/** Every measured widget (the API's `REC_WIDGET`, `docs/recommendations-reference.md`). */
export const REC_WIDGETS = [
    "similar",
    "also_viewed",
    "goes_with",
    "keep_shopping",
    "category_picks",
    "price_band",
    "deals_for_you",
    "related_viewed",
    "popular_in_categories",
    "picked_for_you",
    "cart_complements",
    "next_order",
    "empty_state",
    "best_sellers",
    "trending",
    "category_shortcuts",
    "deals_card",
] as const;
export type RecWidget = (typeof REC_WIDGETS)[number];
/** `public`: a widget that is the same for everyone (the product page's lists, the cart's complements). */
export type RecSource = "personal" | "fallback" | "public";
/** An experiment arm. */
export type RecVariant = "treatment" | "holdout";
/** What a measured widget reports: an arm, or `none` for a public widget (never part of the experiment). */
export type RecBeaconVariant = RecVariant | "none";

export interface RecArm {
    variant: RecVariant;
    eligible: boolean;
    analyzed: boolean;
}

export interface RecImpression {
    widget: RecWidget;
    source: RecSource;
    variant: RecBeaconVariant;
    viewable: boolean;
}

export interface RecEvent {
    kind: "click" | "add";
    widget: RecWidget;
    source: RecSource;
    variant: RecBeaconVariant;
    product_id: number;
    position?: number;
    request_id?: string;
}

/** What `/api/visit` receives for kind `r`. */
export interface RecBeaconBody {
    k: "r";
    arm?: RecArm;
    imp?: RecImpression[];
    ev?: RecEvent[];
    adds?: number;
    /** `navigator.webdriver`: automation is dropped. */
    wd: boolean;
}

/** The API takes at most this many impressions or events per beacon. */
export const MAX_ITEMS = 20;

const ENDPOINT = "/api/visit";
const CLICKS_KEY = "raayti.rec_clicks";

/** The page view's queue (module state: one per tab, reset after each flush). */
interface Queue {
    arm: RecArm | null;
    impressions: RecImpression[];
    events: RecEvent[];
    adds: number;
}

let queue: Queue = { arm: null, impressions: [], events: [], adds: 0 };
let listening = false;

/** The beacon for a queue, or `null` when there is nothing to report (pure). */
export function buildRecBeacon(state: Queue, webdriver: boolean): RecBeaconBody | null {
    if (state.impressions.length === 0 && state.events.length === 0 && state.adds === 0 && !state.arm) return null;
    const body: RecBeaconBody = { k: "r", wd: webdriver };
    if (state.arm) body.arm = state.arm;
    if (state.impressions.length > 0) body.imp = state.impressions.slice(0, MAX_ITEMS);
    if (state.events.length > 0) body.ev = state.events.slice(0, MAX_ITEMS);
    if (state.adds > 0) body.adds = Math.min(50, state.adds);
    return body;
}

function send(body: RecBeaconBody): void {
    const json = JSON.stringify(body);
    try {
        const blob = new Blob([json], { type: "application/json" });
        if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(ENDPOINT, blob)) return;
        void fetch(ENDPOINT, {
            method: "POST",
            body: json,
            headers: { "content-type": "application/json" },
            keepalive: true,
            credentials: "same-origin",
        }).catch(() => undefined);
    } catch {
        /** Measurement never bothers the shopper. */
    }
}

/** Send what the page view collected (page hide), then start a new queue. */
export function flushRecs(): void {
    const body = buildRecBeacon(queue, navigator.webdriver === true);
    queue = { arm: null, impressions: [], events: [], adds: 0 };
    if (body) send(body);
}

function listen(): void {
    if (listening || typeof window === "undefined") return;
    listening = true;
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flushRecs();
    });
    window.addEventListener("pagehide", flushRecs);
}

/** The visit's arm from the personal response (only analysed visits are recorded by the API). */
export function noteArm(arm: RecArm): void {
    listen();
    queue.arm = arm;
}

/** One widget shown on this page view; returns a function that marks it viewable. */
export function noteImpression(impression: Omit<RecImpression, "viewable">): () => void {
    listen();
    const entry: RecImpression = { ...impression, viewable: false };
    queue.impressions.push(entry);
    return () => {
        entry.viewable = true;
    };
}

function readClicks(): Record<string, Omit<RecEvent, "kind" | "product_id">> {
    try {
        return JSON.parse(window.sessionStorage.getItem(CLICKS_KEY) ?? "{}") as Record<
            string,
            Omit<RecEvent, "kind" | "product_id">
        >;
    } catch {
        return {};
    }
}

/** A click on a recommended item: reported now, and remembered for a later add to cart. */
export function noteClick(event: Omit<RecEvent, "kind">): void {
    const click: RecEvent = { ...event, kind: "click" };
    send({ k: "r", ev: [click], wd: navigator.webdriver === true });
    try {
        const clicks = readClicks();
        const { product_id: productId, ...rest } = event;
        clicks[String(productId)] = rest;
        window.sessionStorage.setItem(CLICKS_KEY, JSON.stringify(clicks));
    } catch {
        /** Storage blocked: the later add is still counted, just not linked to the click. */
    }
}

/** An add to cart (any page): counted for the visit, and linked to an earlier recommendation click. */
export function noteCartAdd(productId: number): void {
    listen();
    queue.adds += 1;
    const click = readClicks()[String(productId)];
    if (click) queue.events.push({ ...click, kind: "add", product_id: productId });
}
