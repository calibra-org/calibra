/**
 * The storefront query cache's rules, as pure values and functions (tested in
 * `query-policy.test.ts`; `query-provider.tsx` and `session-seed.tsx` apply them).
 */

/** How long a read counts as fresh unless its hook says otherwise: no refetch on every mount. */
export const DEFAULT_STALE_MS = 60_000;

/**
 * How long an unused entry is kept: an infinite listing, a suggestion list or a recently viewed
 * rail survives a long trip away and comes back with its loaded pages (TanStack's default is 5 min).
 */
export const DEFAULT_GC_MS = 30 * 60_000;

/** After the tab was hidden at least this long, the cart is re-read (another tab may have changed it). */
export const HIDDEN_REFETCH_MS = 5 * 60_000;

/** Whether a tab that became visible at `now`, hidden since `hiddenAt`, should re-read the cart. */
export function shouldRefetchAfterHidden(hiddenAt: number | null, now: number): boolean {
    return hiddenAt !== null && now - hiddenAt >= HIDDEN_REFETCH_MS;
}

/** The personal values the server already knows at render time (the `SessionSeed`). */
export type SeedPart = "cart" | "favorites" | "session";

/** A stable fingerprint per seed part; JSON is enough (the server serializes these values anyway). */
export type SeedPrints = Readonly<Record<SeedPart, string>>;

export function seedPrints(seed: Readonly<Record<SeedPart, unknown>>): SeedPrints {
    return {
        cart: JSON.stringify(seed.cart ?? null),
        favorites: JSON.stringify(seed.favorites ?? null),
        session: JSON.stringify(seed.session ?? null),
    };
}

/**
 * Which parts of a new server seed to write into the cache. The first seed writes everything (the
 * one hydration). After that, only parts whose SERVER value changed since the last seed: a server
 * render that happens to repeat what it said before (a layout replayed from the router cache, a
 * re-render for an unrelated write) never overwrites a newer value a mutation already wrote, while
 * real server-side changes (sign-in merged a cart, sign-out) still land.
 */
export function changedSeedParts(previous: SeedPrints | null, next: SeedPrints): SeedPart[] {
    const parts: SeedPart[] = ["cart", "favorites", "session"];
    if (previous === null) return parts;
    return parts.filter((part) => previous[part] !== next[part]);
}

/**
 * Whether the cart query may fetch on its own: only once a value has landed in the cache (the
 * session seed hole, or a mutation's result). The seed streams in after the cached shell, so the
 * header badge mounts first; fetching then would read the cart a second time (`GET /api/cart`)
 * while the hole is already bringing it. An explicit `refetch()` (the "try again") always runs.
 */
export function cartQueryEnabled(dataUpdatedAt: number | undefined): boolean {
    return (dataUpdatedAt ?? 0) > 0;
}
