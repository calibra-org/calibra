import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { PlatformError } from "#exceptions/platform_error";
import SupportTicket from "#models/support_ticket";
import { ticketNotFound } from "#services/support/ticket_rules";
import { currentTenantId, runWithTenant } from "#services/tenant_context";

/**
 * How the console (`docs/support.md` §3) touches a shop's tickets. Platform routes are global (no
 * request tenant context), so each console write opens ONE transaction on `postgres_admin` that also
 * sets `app.current_tenant` and runs inside {@link runWithTenant}. The tenant-scoped models then bind
 * to it and stamp `tenant_id` on insert, the shared ticket services (`writeEvent`, `sla_service`,
 * `nudgeTicket`, `dispatchSupportNotify`) work unchanged, and every query still names `tenant_id`
 * explicitly (the admin role bypasses RLS, so the filter is the isolation).
 */

export function admin() {
    return db.connection("postgres_admin");
}

/** A ticket's shop, by its global id, or `null`. */
export async function tenantOfTicket(ticketId: number): Promise<number | null> {
    if (!Number.isSafeInteger(ticketId) || ticketId <= 0) return null;
    const row = (await admin().from("support_tickets").where("id", ticketId).select("tenant_id").first()) as {
        tenant_id: number | string;
    } | null;
    return row ? Number(row.tenant_id) : null;
}

/** Runs `fn` in `tenantId`'s context on one `postgres_admin` transaction (committed when it resolves). */
export async function withShopContext<T>(tenantId: number, fn: (trx: TransactionClientContract) => Promise<T>): Promise<T> {
    return admin().transaction(async (trx) => {
        await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        return runWithTenant(BigInt(tenantId), trx, () => fn(trx));
    });
}

/**
 * Loads ticket `ticketId` (locked `FOR UPDATE` when `lock`) inside its shop's context and runs `fn`
 * with it. 404 `E_TICKET_NOT_FOUND` when there is no such ticket.
 */
export async function withTicket<T>(
    ctx: HttpContext | null,
    ticketId: number,
    fn: (ticket: SupportTicket, trx: TransactionClientContract) => Promise<T>,
    opts: { lock?: boolean } = {},
): Promise<T> {
    const tenantId = await tenantOfTicket(ticketId);
    if (tenantId === null) throw ticketNotFound(ctx);
    return withShopContext(tenantId, async (trx) => {
        const query = SupportTicket.query().where("tenant_id", String(currentTenantId())).where("id", ticketId);
        if (opts.lock) query.forUpdate();
        const ticket = await query.first();
        if (!ticket) throw ticketNotFound(ctx);
        return fn(ticket, trx);
    });
}

/** The signed-in operator's id (the `platformAuth` middleware guarantees one). */
export function operatorIdOf(ctx: HttpContext): number {
    if (!ctx.platformUser) throw new PlatformError(401, "E_UNAUTHORIZED", "Unauthorized");
    return Number(ctx.platformUser.id);
}

/** A positive id from a path segment, else 404 with `code`. */
export function pathId(value: unknown, code = "E_NOT_FOUND"): number {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) throw new PlatformError(404, code, "Not found");
    return id;
}
