/**
 * Time-based flips for cached catalog data. A sale window or a deal starting or ending is not a
 * write, so no webhook busts it: an entry that shows prices must not outlive the next such
 * boundary. Pure (the clock is an argument), so the cutoff is unit-tested.
 */

/** The `catalog` profile's server revalidate window (seconds): entries with no nearer boundary use the profile. */
export const CATALOG_REVALIDATE_SECONDS = 300;

/** Next enforces a 30 s floor on a client `stale`; shorter boundaries still cap the server lifetime. */
const MIN_STALE_SECONDS = 30;

/** The fields of a product (or a deal block) that schedule a price flip. */
export interface PriceWindow {
    on_sale?: boolean;
    sale_starts_at?: string | null;
    sale_ends_at?: string | null;
    deal?: { starts_at?: string | null; ends_at?: string | null } | null;
}

/** An inline `cacheLife()` profile. */
export interface InlineLife {
    stale: number;
    revalidate: number;
    expire: number;
}

function epoch(value: string | null | undefined): number | null {
    if (!value) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
}

/** The earliest future boundary (epoch ms) among the windows, or `null` when none is ahead. */
export function nextBoundary(windows: readonly PriceWindow[], nowMs: number): number | null {
    let soonest: number | null = null;
    const consider = (value: string | null | undefined) => {
        const at = epoch(value);
        if (at !== null && at > nowMs && (soonest === null || at < soonest)) soonest = at;
    };
    for (const item of windows) {
        consider(item.sale_starts_at);
        consider(item.sale_ends_at);
        consider(item.deal?.starts_at);
        consider(item.deal?.ends_at);
    }
    return soonest;
}

/**
 * The inline profile that caps an entry at the next price boundary, or `null` when the boundary is
 * further away than the `catalog` profile's own window (then `cacheLife("catalog")` applies).
 * Revalidate and expire both stop at the boundary, so no request after it is served the old price
 * (expire is a hard miss, not stale-while-revalidate).
 */
export function boundaryLife(windows: readonly PriceWindow[], nowMs: number): InlineLife | null {
    const at = nextBoundary(windows, nowMs);
    if (at === null) return null;
    const seconds = Math.max(1, Math.ceil((at - nowMs) / 1000));
    if (seconds >= CATALOG_REVALIDATE_SECONDS) return null;
    return { stale: Math.max(MIN_STALE_SECONDS, Math.min(60, seconds)), revalidate: seconds, expire: seconds };
}
