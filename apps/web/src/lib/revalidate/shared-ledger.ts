/**
 * The shared cache tag ledger (`apps/web/cache/ledger.mjs`), reached through `globalThis`. Next loads
 * the cache handlers outside the app bundle, so importing the file here would create a second, empty
 * copy; the ledger publishes its surface on `globalThis.__calibraCacheLedger` instead. `null` when no
 * custom handler is loaded (`next dev`, or before the first cache access of the process).
 */

export interface SharedLedger {
    /** Record an expiry; `false` when Redis is configured but the write did not reach it. */
    write(tags: string[], durations?: { expire?: number }): Promise<boolean>;
    /** The latest expiry among `tags` that has already happened (ms, 0 when none). */
    expiredAt(tags: string[], now?: number): number;
    /** Claim a delivery id across replicas: `false` = already taken, `null` = shared store unavailable. */
    claimDelivery?(id: string): Promise<boolean | null>;
    /** Give a claimed delivery id back so the sender's retry is applied. */
    releaseDelivery?(id: string): Promise<void>;
}

export function sharedLedger(): SharedLedger | null {
    const ledger = (globalThis as { __calibraCacheLedger?: SharedLedger }).__calibraCacheLedger;
    return ledger ?? null;
}

/**
 * Claim a webhook delivery id: this process's guard first, then the shared store, so a captured
 * delivery replayed on ANOTHER replica inside the signature window is a duplicate too. When the shared
 * store is not configured or unreachable the local guard decides alone.
 */
export async function claimDelivery(
    local: { claim(id: string, nowMs: number): boolean },
    shared: SharedLedger | null,
    id: string,
    nowMs: number,
): Promise<boolean> {
    if (!local.claim(id, nowMs)) return false;
    const claimed = shared?.claimDelivery ? await shared.claimDelivery(id).catch(() => null) : null;
    return claimed !== false;
}

/** Undo {@link claimDelivery} after a failed delivery (both guards), so the sender's retry is applied. */
export async function releaseDelivery(
    local: { release(id: string): void },
    shared: SharedLedger | null,
    id: string,
): Promise<void> {
    local.release(id);
    await shared?.releaseDelivery?.(id).catch(() => undefined);
}
