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
}

export function sharedLedger(): SharedLedger | null {
    const ledger = (globalThis as { __calibraCacheLedger?: SharedLedger }).__calibraCacheLedger;
    return ledger ?? null;
}
