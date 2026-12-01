import type { StorefrontTenant } from "./current-tenant";

/**
 * The proxy's tenant lookup cache (docs/performance.md §8.10 P5a): every shop request needs the
 * tenant behind its Host, and asking the API each time cost 3–5 calls per page load. Kept in-process
 * (the proxy cannot use `'use cache'`), bounded, and short-lived:
 *
 * - an active shop is reused for {@link OK_TTL_MS};
 * - "not found" / "unavailable" answers for {@link MISS_TTL_MS}, so a reopened shop comes back quickly
 *   and a burst of random Hosts costs one call each, at most {@link MAX_ENTRIES} kept;
 * - a webhook bust of `t:{slug}` or `t:{slug}:tenant` drops the shop on the replica that received it
 *   ({@link forgetTenantSlug}), and the other replicas see the same bust in the shared cache ledger
 *   (when it has synced) and refetch. Otherwise a status change shows within {@link OK_TTL_MS}.
 *
 * State lives on `globalThis`: the proxy and the webhook route are separate bundles in one process.
 */

export type TenantOutcome = { status: "ok"; tenant: StorefrontTenant } | { status: "not-found" } | { status: "unavailable" };

export const OK_TTL_MS = 60_000;
export const MISS_TTL_MS = 10_000;
export const MAX_ENTRIES = 1_000;

interface Slot {
    outcome: TenantOutcome;
    at: number;
}

const G = globalThis as { __calibraTenantLookup?: Map<string, Slot> };

function store(): Map<string, Slot> {
    G.__calibraTenantLookup ??= new Map();
    return G.__calibraTenantLookup;
}

function ledgerExpiredAt(tags: string[]): number {
    const ledger = (globalThis as { __calibraCacheLedger?: { expiredAt(tags: string[]): number } }).__calibraCacheLedger;
    return ledger ? ledger.expiredAt(tags) : 0;
}

/** The cached outcome for a Host ref, or `undefined` when it must be fetched. */
export function cachedTenant(ref: string, now: number = Date.now()): TenantOutcome | undefined {
    const map = store();
    const slot = map.get(ref);
    if (!slot) return undefined;
    const ttl = slot.outcome.status === "ok" ? OK_TTL_MS : MISS_TTL_MS;
    const purged =
        slot.outcome.status === "ok" &&
        ledgerExpiredAt([`t:${slot.outcome.tenant.slug}`, `t:${slot.outcome.tenant.slug}:tenant`]) > slot.at;
    if (now - slot.at > ttl || purged) {
        map.delete(ref);
        return undefined;
    }
    map.delete(ref);
    map.set(ref, slot);
    return slot.outcome;
}

/** Remember an outcome (the oldest entry goes once {@link MAX_ENTRIES} is reached). */
export function rememberTenant(ref: string, outcome: TenantOutcome, now: number = Date.now()): void {
    const map = store();
    map.delete(ref);
    map.set(ref, { outcome, at: now });
    while (map.size > MAX_ENTRIES) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
    }
}

/** Drop every ref that resolved to `slug` (its subdomain and any custom domain). */
export function forgetTenantSlug(slug: string): void {
    const map = store();
    for (const [ref, slot] of map) {
        if (ref === slug || (slot.outcome.status === "ok" && slot.outcome.tenant.slug === slug)) map.delete(ref);
    }
}

/** Tests only. */
export function clearTenantLookup(): void {
    store().clear();
}
