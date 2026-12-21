import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { currentTrx, maybeTenantContext } from "#services/tenant_context";

/**
 * Per-tenant monotonic numbering for orders, refunds, returns and sales documents (proformas and
 * invoices, `docs/invoices.md` §2.3). Each tenant's counters restart independently — tenant A and tenant B can both have order #1000. This is the ONLY
 * allocator: storefront drafts, admin drafts, refunds, and the bulk seeder all draw from it, so no
 * two writers can hand out the same `(tenant_id, number)` pair.
 *
 * Mechanism: one `INSERT … ON CONFLICT DO UPDATE … RETURNING` on the tenant's
 * `tenant_number_counters` row, run on the caller's (request) transaction. The upsert takes the
 * counter row's lock, so concurrent allocations for the same tenant serialize at the engine level
 * and never collide; the lock is held until the transaction ends, and other tenants' rows are never
 * touched. It works unchanged under RLS (`raayti_app`, NOBYPASSRLS) because the counter row and the
 * history it consults both carry the transaction's `app.current_tenant`.
 *
 * Self-healing floor: the counter never hands out a number at or below the tenant's highest existing
 * number in the backing table (`GREATEST(counter, MAX(number) + 1)`). Rows written with explicit
 * numbers by seeders, importers, or a lagging counter therefore cannot cause a unique-violation 500.
 * The `MAX` reads the `(tenant_id, number)` unique index backwards — one index probe per allocation.
 */
export type CounterKind = "order" | "refund" | "return" | "proforma" | "sales_invoice";

interface CounterSpec {
    /** First number handed out for a tenant with no history (matches the old sequences' START 1000). */
    start: number;
    /** Table + column holding the allocated numbers, consulted for the self-healing floor. */
    table: string;
    column: string;
}

const COUNTERS: Record<CounterKind, CounterSpec> = {
    order: { start: 1000, table: "orders", column: "order_number" },
    refund: { start: 1000, table: "order_refunds", column: "refund_number" },
    return: { start: 1000, table: "return_requests", column: "return_number" },
    proforma: { start: 1000, table: "sales_invoices", column: "proforma_number" },
    sales_invoice: { start: 1000, table: "sales_invoices", column: "invoice_number" },
};

export interface NumberingOptions {
    /** Transaction to allocate on. Defaults to the active request transaction ({@link currentTrx}). */
    client?: QueryClientContract;
    /**
     * Tenant to allocate for. Defaults to the active tenant context, then to the connection's
     * `app.current_tenant` GUC (the same value the `tenant_id` column default and RLS read).
     */
    tenantId?: bigint | number;
}

/**
 * Allocate and return the next number for `kind` within the tenant. The number is reserved for the
 * calling transaction; a rollback releases the lock and the counter advance together, so a rolled-back
 * allocation is handed out again (unlike a sequence, which would burn it).
 */
export async function nextNumber(kind: CounterKind, opts: NumberingOptions = {}): Promise<number> {
    return reserveNumberBlock(kind, 1, opts);
}

/**
 * Reserve a contiguous block of `count` numbers for `kind` within the tenant and return the FIRST
 * number in the block (the caller assigns `base`, `base + 1`, … `base + count - 1`). One atomic
 * upsert advances the counter by `count` under its row lock. Used by bulk inserts (`db:bulk-seed`)
 * that would otherwise call {@link nextNumber} once per row. With `count <= 0` nothing is reserved
 * and the next number that would be handed out is returned.
 */
export async function reserveNumberBlock(kind: CounterKind, count: number, opts: NumberingOptions = {}): Promise<number> {
    const spec = COUNTERS[kind];
    const client = opts.client ?? currentTrx();
    const tenantId = await resolveTenantId(client, opts.tenantId);
    const step = Math.max(0, Math.trunc(count));

    const result = await client.rawQuery(
        `WITH p AS (SELECT CAST(? AS bigint) AS tenant_id, CAST(? AS text) AS kind, CAST(? AS bigint) AS start, CAST(? AS bigint) AS step)
         INSERT INTO tenant_number_counters AS c (tenant_id, kind, next_value)
         SELECT p.tenant_id, p.kind,
                GREATEST(p.start, COALESCE((SELECT MAX(t.${spec.column}) FROM ${spec.table} t WHERE t.tenant_id = p.tenant_id), 0) + 1) + p.step
           FROM p
         ON CONFLICT (tenant_id, kind) DO UPDATE
            SET next_value = GREATEST(c.next_value, EXCLUDED.next_value - CAST(? AS bigint)) + CAST(? AS bigint),
                updated_at = now()
         RETURNING c.next_value - CAST(? AS bigint) AS base`,
        [tenantId, kind, spec.start, step, step, step, step],
    );

    return Number(result.rows[0].base);
}

async function resolveTenantId(client: QueryClientContract, explicit: bigint | number | undefined): Promise<string> {
    if (explicit !== undefined) return String(explicit);
    const context = maybeTenantContext();
    if (context) return String(context.tenantId);

    const result = await client.rawQuery("SELECT NULLIF(current_setting('app.current_tenant', true), '') AS tenant_id");
    const guc = result.rows[0]?.tenant_id;
    if (guc === null || guc === undefined) {
        throw new Error(
            "Number allocation needs a tenant: no tenant context, no explicit tenantId, and app.current_tenant is unset.",
        );
    }
    return String(guc);
}
