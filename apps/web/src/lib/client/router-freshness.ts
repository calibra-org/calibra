import { routes } from "#/lib/routes";
/**
 * How old the page the router is showing probably is, per URL, so a revisit served from the
 * router's client cache can refresh itself quietly (`useQuietRefresh`) and a fresh server render
 * never refreshes twice.
 *
 * Next does not expose its cache entries, so this mirrors them from what the storefront does:
 * a full prefetch (`ShopLink`) keeps a URL for `staleTimes.static`, a navigation render for
 * `staleTimes.dynamic`, and history traversal (back / forward) always restores from the cache,
 * however old. Keys are the browser's own `pathname + search` (percent-encoded, locale prefix
 * included), the form both an `<a href>` and `window.location` give.
 *
 * `router.refresh()` is not scoped to the page on screen: Next 16.4 drops every prefetched page
 * and the back/forward cache with it. So a refresh clears this ledger too and tells the links
 * ({@link onRouterInvalidated}) so the eager ones warm their routes again.
 *
 * Pure apart from the module-level ledger; {@link revisitAction} is the tested decision table.
 */

/** `experimental.staleTimes` in `next.config.ts`, in ms. Keep the two in step. */
export const STALE_DYNAMIC_MS = 300_000;
export const STALE_STATIC_MS = 300_000;

/** A page a link revisits from the cache is refreshed quietly once it is older than this. */
export const QUIET_REFRESH_AFTER_MS = 60_000;

/**
 * Back / forward refreshes only past the 5-minute safety TTL: a refresh empties the whole client
 * cache, and back/forward is the one navigation that is already instant everywhere.
 */
export const TRAVERSAL_REFRESH_AFTER_MS = STALE_STATIC_MS;

/** Paths whose content is personal or live (cart, checkout, account, login): refreshed on every cached revisit. */
const LIVE_ROOTS = [routes.cart, routes.checkout.start, routes.account.overview, routes.login].map((route) => route.generate());

export interface Freshness {
    /** When the router last received this URL's payload. */
    at: number;
    /** How long the router keeps it. */
    keepMs: number;
}

export type RevisitAction = "fresh" | "cached" | "refresh";

/**
 * Live paths whose personal content is client state (the cart page renders the shared cart query):
 * a revisit re-reads that query (one `GET /api/cart`) instead of refreshing the router, which would
 * empty the whole client cache and put every later revisit back on its skeleton.
 */
const CLIENT_LIVE_ROOTS = [routes.cart.generate()];

function withoutLocale(pathname: string, locales: readonly string[]): string {
    let path = pathname;
    for (const locale of locales) {
        if (path === `/${locale}`) path = "/";
        else if (path.startsWith(`/${locale}/`)) path = path.slice(locale.length + 1);
    }
    return path;
}

function under(path: string, roots: readonly string[]): boolean {
    return roots.some((root) => path === root || path.startsWith(`${root}/`));
}

/** Strips the optional locale prefix (`/en/cart` → `/cart`) before matching a path against the live roots. */
export function isLivePath(pathname: string, locales: readonly string[] = ["en", "fa"]): boolean {
    return under(withoutLocale(pathname, locales), LIVE_ROOTS);
}

/** Whether a live path's personal content is client state, refreshed by re-reading its query (see {@link CLIENT_LIVE_ROOTS}). */
export function isClientLivePath(pathname: string, locales: readonly string[] = ["en", "fa"]): boolean {
    return under(withoutLocale(pathname, locales), CLIENT_LIVE_ROOTS);
}

const cartRevisitListeners = new Set<() => void>();

/** Run `listener` when a cached cart page is revisited (the query provider re-reads the cart). Returns the unsubscribe. */
export function onCartRevisit(listener: () => void): () => void {
    cartRevisitListeners.add(listener);
    return () => {
        cartRevisitListeners.delete(listener);
    };
}

/** Announce a revisit of the cart page shown from the router cache. */
export function notifyCartRevisit(): void {
    for (const listener of cartRevisitListeners) listener();
}

/**
 * What a navigation that just landed on a URL means:
 * - `fresh`: the router had nothing usable, so the server rendered it just now;
 * - `cached`: shown from the cache and young enough to keep;
 * - `refresh`: shown from the cache and older than the quiet-refresh threshold (one minute for a link
 *   revisit, five for back / forward, any age for live paths).
 */
export function revisitAction({
    entry,
    now,
    traversal,
    live,
}: {
    entry: Freshness | undefined;
    now: number;
    /** Back / forward: the router restores the history entry from its cache whatever its age. */
    traversal: boolean;
    live: boolean;
}): RevisitAction {
    if (!entry) return "fresh";
    const age = now - entry.at;
    if (!traversal && age >= entry.keepMs) return "fresh";
    if (live) return age > 0 ? "refresh" : "cached";
    return age > (traversal ? TRAVERSAL_REFRESH_AFTER_MS : QUIET_REFRESH_AFTER_MS) ? "refresh" : "cached";
}

const ledger = new Map<string, Freshness>();
/** Bounds the ledger on a very long session; the oldest URLs go first. */
const LEDGER_MAX = 200;

/**
 * Record that the router just received (or is about to receive) a new payload for `key`, kept for
 * `keepMs`. An earlier full prefetch may outlive it (a refresh of a prefetched URL), so the longer
 * horizon wins.
 */
export function markFresh(key: string, keepMs: number, now = Date.now()): void {
    const current = ledger.get(key);
    const horizon = Math.max(current ? current.at + current.keepMs : 0, now + keepMs);
    ledger.delete(key);
    ledger.set(key, { at: now, keepMs: horizon - now });
    if (ledger.size > LEDGER_MAX) {
        const oldest = ledger.keys().next().value;
        if (oldest !== undefined) ledger.delete(oldest);
    }
}

export function freshnessOf(key: string): Freshness | undefined {
    return ledger.get(key);
}

/** The ledger key of an absolute or root-relative URL: its `pathname + search`. */
export function freshnessKey(url: string, origin = "http://localhost"): string {
    const parsed = new URL(url, origin);
    return parsed.pathname + parsed.search;
}

/** Forget every URL: the router just dropped its cache (a refresh). */
export function clearFreshness(): void {
    ledger.clear();
}

const invalidationListeners = new Set<() => void>();

/** Run `listener` whenever the storefront refreshes the router (its client cache is gone). Returns the unsubscribe. */
export function onRouterInvalidated(listener: () => void): () => void {
    invalidationListeners.add(listener);
    return () => {
        invalidationListeners.delete(listener);
    };
}

/** Announce that the router's client cache was just emptied. */
export function notifyRouterInvalidated(): void {
    for (const listener of invalidationListeners) listener();
}
