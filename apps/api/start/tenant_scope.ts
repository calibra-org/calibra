import { BaseModel } from "@adonisjs/lucid/orm";
import type { LucidRow } from "@adonisjs/lucid/types/model";
/**
 * Global tenant-scoping for every per-tenant model. Rather than add the `TenantScoped` mixin to
 * ~85 model files, this preload auto-discovers the models in `app/models/` and applies the same two
 * behaviours to each one that declares a `tenantId` column. Operating on the concrete model class
 * (not the generated `<Entity>Schema` base) is required — Lucid does NOT propagate a parent class's
 * dynamically-added hooks/overrides to already-resolved subclasses.
 *
 *  - **On insert** a `before('create')` hook stamps `tenant_id` from the active request context (when
 *    unset) so the row satisfies the RLS `WITH CHECK` policy, and binds the row to the request
 *    transaction so the write rides the GUC-bearing connection.
 *  - **On read** the static `query()` is wrapped to default the query client to the request
 *    transaction. This is load-bearing: `tenant_context_middleware` wraps the whole request in one
 *    transaction, so a plain `Model.query()` on a fresh pooled connection neither sees rows written
 *    earlier in the same request (read-after-write) nor — under fail-closed RLS on `raayti_app` —
 *    any tenant rows at all. Because static `find`/`findBy`/`first`/relation preloads all funnel
 *    through `query()`, wrapping it covers the whole read surface.
 *  - **Upserts and bulk writes** (`updateOrCreate`, `createMany`, `updateOrCreateMany`,
 *    `fetchOrCreateMany`, `fetchOrNewUpMany`, `createManyQuietly`) open their own transaction rather
 *    than going through `query()`, so they are defaulted to the request transaction separately.
 *
 * On a global / platform / no-context path these behaviours are no-ops and the model uses the default
 * connection as usual (raw inserts and the seeder set `tenant_id` explicitly).
 *
 * `User` / `OtpCode` additionally use the `TenantScoped` mixin; the duplicate create-stamp and the
 * idempotent `client`-already-set guard make the double application harmless.
 */
import { readdir } from "node:fs/promises";

import { maybeTenantContext } from "#services/tenant_context";

function stampTenant(row: LucidRow & { tenantId?: bigint | number | null }) {
    const ctx = maybeTenantContext();
    if (!ctx) {
        return;
    }
    if (row.tenantId === undefined || row.tenantId === null) {
        row.tenantId = ctx.tenantId;
    }
    if (!row.$trx) {
        row.useTransaction(ctx.trx);
    }
}

/**
 * Wrap the model's static `query()` so it rides the request transaction when a tenant context is
 * active. `inherited` is resolved off the prototype chain and invoked with the concrete model as
 * `this`, so the correct `static table` resolves (the same reason {@link TenantScoped} uses
 * `super.query`). Internal `this.query()` callers (`find`, `first`, …) hit this wrapper, not
 * `inherited`, so there is no recursion.
 */
function bindQueryToTenant(model: typeof BaseModel): void {
    const inherited = Object.getPrototypeOf(model).query as (...args: unknown[]) => unknown;
    model.query = function tenantScopedQuery(this: typeof BaseModel, ...args: unknown[]) {
        const ctx = maybeTenantContext();
        const options = args[0] as { client?: unknown } | undefined;
        if (ctx && (options === undefined || options.client === undefined)) {
            args[0] = { ...options, client: ctx.trx };
        }
        return inherited.apply(this, args);
    } as typeof model.query;
}

/**
 * The static helpers that open their OWN managed transaction (`managedTransaction`) on
 * `options.client ?? <model's default connection>`, with the index of their `options` argument. With
 * no client they run on a second pool connection: no `app.current_tenant`, so under `raayti_app` the
 * lookup sees zero rows and the insert fails RLS `WITH CHECK` (500 in production, green under the
 * superuser suite); they also miss the request's uncommitted rows and hold a second connection while
 * the request holds its own. Their inner `query({ client: trx })` already carries a client, so the
 * `query()` wrapper never reaches them — each is defaulted to the request transaction here instead.
 */
const SELF_TRANSACTING_STATICS = {
    createMany: 1,
    createManyQuietly: 1,
    updateOrCreate: 2,
    updateOrCreateMany: 2,
    fetchOrCreateMany: 2,
    fetchOrNewUpMany: 2,
} as const;

function bindSelfTransactingStaticsToTenant(model: typeof BaseModel): void {
    const target = model as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const [name, optionsIndex] of Object.entries(SELF_TRANSACTING_STATICS)) {
        const inherited = Object.getPrototypeOf(model)[name] as ((...args: unknown[]) => unknown) | undefined;
        if (typeof inherited !== "function") {
            continue;
        }
        target[name] = function tenantScopedStatic(this: typeof BaseModel, ...args: unknown[]) {
            const ctx = maybeTenantContext();
            const options = args[optionsIndex] as { client?: unknown } | undefined;
            if (ctx && (options === undefined || options.client === undefined)) {
                args[optionsIndex] = { ...options, client: ctx.trx };
            }
            return inherited.apply(this, args);
        };
    }
}

const modelsDir = new URL("../app/models/", import.meta.url);
const entries = await readdir(modelsDir);

for (const file of entries) {
    if (!file.endsWith(".js") && !file.endsWith(".ts")) {
        continue;
    }
    const imported = await import(new URL(file, modelsDir).href);
    const model = imported.default as (typeof BaseModel & { $columns?: readonly string[] }) | undefined;
    if (typeof model !== "function" || !(model.prototype instanceof BaseModel)) {
        continue;
    }
    model.boot();
    if (!Array.isArray(model.$columns) || !model.$columns.includes("tenantId")) {
        continue;
    }
    model.before("create", stampTenant);
    bindQueryToTenant(model);
    bindSelfTransactingStaticsToTenant(model);
}
