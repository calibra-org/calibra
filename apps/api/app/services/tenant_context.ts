import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request tenant context, carried through the async call tree by `AsyncLocalStorage` so any
 * code reached from a request — controllers, services, model hooks — can read the active tenant
 * without threading it through every signature.
 *
 * `trx` is the per-request transaction opened by `tenant_context_middleware`; it has already issued
 * `SET LOCAL app.current_tenant = <id>` as its first statement, so every query that runs on this
 * transaction is filtered by the RLS policy. Tenant-scoped DB work MUST ride this transaction (the
 * {@link [TenantScoped]} mixin binds models to it automatically) — a query on a fresh pooled
 * connection has no GUC and, thanks to fail-closed RLS, returns zero rows.
 */
export interface TenantContext {
    tenantId: bigint;
    readonly trx: TransactionClientContract;
}

/**
 * Thrown when a lazily opened request reads the transaction before anything opened it. A lazy
 * request (see {@link runWithLazyTenant}) only opens its transaction on a cache miss; code that
 * touches the database outside a cached factory must `await ensureTenantTrx()` first.
 */
export class TenantTrxNotOpenError extends Error {
    constructor() {
        super("The tenant transaction is not open yet: await ensureTenantTrx() before touching the database");
        this.name = "TenantTrxNotOpenError";
    }
}

/**
 * The live context object. An eager context (requests, jobs) is born with its transaction; a lazy
 * one carries an opener and creates the transaction on first use, so a request answered entirely
 * from the cache never runs `BEGIN` / `set_config` / `COMMIT`. Once the owner {@link close}s it, a
 * late caller (a background cache refresh after the response) cannot open a transaction nobody
 * would commit.
 */
export class TenantStore implements TenantContext {
    #trx: TransactionClientContract | null;
    #opening: Promise<TransactionClientContract> | null = null;
    #closed = false;

    constructor(
        readonly tenantId: bigint,
        trx: TransactionClientContract | null,
        private readonly opener: (() => Promise<TransactionClientContract>) | null = null,
    ) {
        this.#trx = trx;
    }

    get trx(): TransactionClientContract {
        if (this.#trx) return this.#trx;
        throw new TenantTrxNotOpenError();
    }

    /** Whether the transaction exists (always true for an eager context). */
    get isOpen(): boolean {
        return this.#trx !== null;
    }

    /** The transaction, opening it once on first call for a lazy context. */
    async ensure(): Promise<TransactionClientContract> {
        if (this.#trx) return this.#trx;
        if (this.#closed || !this.opener) throw new TenantTrxNotOpenError();
        this.#opening ??= this.opener().then((trx) => {
            this.#trx = trx;
            return trx;
        });
        return this.#opening;
    }

    /** No transaction may be opened after this (the owner is about to settle the request). */
    async close(): Promise<TransactionClientContract | null> {
        this.#closed = true;
        if (this.#opening) await this.#opening.catch(() => undefined);
        return this.#trx;
    }
}

const storage = new AsyncLocalStorage<TenantStore>();

/**
 * Runs `fn` with the given tenant context active. Everything awaited inside sees the same
 * `tenantId` + `trx` via {@link currentTenantId} / {@link currentTrx}.
 */
export function runWithTenant<T>(tenantId: bigint, trx: TransactionClientContract, fn: () => T): T {
    return storage.run(new TenantStore(tenantId, trx), fn);
}

/**
 * Runs `fn` in a tenant context whose transaction is opened by `opener` on first use: a cache miss
 * (the cache hook awaits {@link ensureTenantTrx} before every factory) or an explicit
 * `ensureTenantTrx()`. The caller owns the returned store and settles its transaction (if any) after
 * calling `close()`.
 */
export function runWithLazyTenant<T>(
    tenantId: bigint,
    opener: () => Promise<TransactionClientContract>,
    fn: (store: TenantStore) => T,
): T {
    const store = new TenantStore(tenantId, null, opener);
    return storage.run(store, () => fn(store));
}

/**
 * The active request transaction, opening it first when the context is lazy. Throws on a global path
 * (no context), like {@link currentTrx}.
 */
export async function ensureTenantTrx(): Promise<TransactionClientContract> {
    const store = storage.getStore();
    if (!store) {
        throw new Error("ensureTenantTrx() called outside a tenant context. Is tenant_context_middleware mounted?");
    }
    return store.ensure();
}

/** The active context, or `undefined` on a global / platform / pre-middleware path. */
export function maybeTenantContext(): TenantStore | undefined {
    return storage.getStore();
}

/** The active tenant id, or `null` when none is set (global paths). */
export function maybeTenantId(): bigint | null {
    return storage.getStore()?.tenantId ?? null;
}

/**
 * The active tenant id on a tenant-scoped path. Throws if called with no context — that signals a
 * tenant-scoped operation leaked onto a global path, a bug we want loud rather than silently
 * fail-closed.
 */
export function currentTenantId(): bigint {
    const store = storage.getStore();
    if (!store) {
        throw new Error("currentTenantId() called outside a tenant context. Is tenant_context_middleware mounted?");
    }
    return store.tenantId;
}

/** The active request transaction. Throws when no tenant context is set (see {@link currentTenantId}). */
export function currentTrx(): TransactionClientContract {
    const store = storage.getStore();
    if (!store) {
        throw new Error("currentTrx() called outside a tenant context. Is tenant_context_middleware mounted?");
    }
    return store.trx;
}

/**
 * Drop-in replacement for `db.transaction(callback)` that keeps tenant-scoped work on the
 * **request transaction**. `tenant_context_middleware` already wraps the whole request in a
 * transaction carrying the `app.current_tenant` GUC; a controller that opened its own
 * `db.transaction()` would run on a *separate* connection that cannot see rows written earlier in
 * the request (e.g. the cart materialized by `cart_middleware`) — producing FK violations and lock
 * contention against the still-open request transaction.
 *
 * When a tenant context is active the callback runs **directly on the request transaction** rather
 * than in a nested SAVEPOINT. This is deliberate: a savepoint releases its locks to the parent on
 * RELEASE, but a model loaded inside the savepoint keeps a reference to the now-closed savepoint, so
 * a later `model.save()` falls back to a *fresh pooled connection* and deadlocks against the lock the
 * parent still holds (e.g. `payment_service.linkLatest` saving an order locked `FOR UPDATE` moments
 * earlier). Reusing the single request transaction means every read, write, and lock lives on one
 * connection — self-deadlock is impossible, and the middleware's commit/rollback at request end is
 * the atomic boundary. On a global / platform / background path (no context) it falls back to a fresh
 * `db.transaction`, preserving the previous behaviour.
 */
export function withTenantTransaction<T>(callback: (trx: TransactionClientContract) => Promise<T>): Promise<T> {
    const store = storage.getStore();
    if (store) {
        return store.ensure().then(callback);
    }
    return db.transaction(callback);
}
