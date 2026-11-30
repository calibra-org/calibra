import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { CacheInvalidation } from "#services/cache_invalidation";
import { InvoiceService } from "#services/platform/invoice_service";
import { PlatformAudit } from "#services/platform/platform_audit";
import { SubscriptionService } from "#services/platform/subscription_service";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";

function admin() {
    return db.connection("postgres_admin");
}

type Status = "active" | "suspended" | "archived";
export type ReasonCode = "non_payment" | "client_request" | "abuse" | "migration" | "technical" | "other";

export type LifecycleCommand =
    | { action: "suspend"; reasonCode: ReasonCode; reason: string }
    | { action: "restore"; reason: string }
    | { action: "archive"; reasonCode: ReasonCode; reason: string; confirmSlug: string; voidOpenInvoices?: boolean }
    | { action: "unarchive"; reason: string }
    | { action: "maintenance"; enabled: boolean; message?: string | null; until?: string | null };

/** Allowed `from` statuses and the resulting `to` status per status-changing action. */
const TRANSITIONS: Record<"suspend" | "restore" | "archive" | "unarchive", { from: Status[]; to: Status }> = {
    suspend: { from: ["active"], to: "suspended" },
    restore: { from: ["suspended"], to: "active" },
    archive: { from: ["active", "suspended"], to: "archived" },
    unarchive: { from: ["archived"], to: "suspended" },
};

const EVENT_KIND = { suspend: "suspended", restore: "restored", archive: "archived", unarchive: "unarchived" } as const;

/**
 * The one path for shop lifecycle changes (suspend / restore / archive / unarchive / maintenance).
 * Each call runs in a single `postgres_admin` transaction: validate the transition against the
 * locked tenant row, update the denormalized columns, append a `tenant_lifecycle_events` row, write
 * the operator audit, then — after commit — evict the cached tenant resolution so the request gate
 * applies the change immediately.
 *
 * Rules: maintenance is only valid while `active`; suspending or archiving clears it. Unarchive lands
 * in `suspended` (a deliberate restore is still required). Archive also cancels the subscription
 * immediately with auto-invoicing off and, with `voidOpenInvoices`, voids every open invoice that has
 * no payments (partly paid ones stay open until their payment is reversed).
 */
export class TenantLifecycleService {
    async transition(ctx: HttpContext, tenantId: number, command: LifecycleCommand): Promise<void> {
        await admin().transaction(async (trx) => {
            const tenant = await trx.from("tenants").where("id", tenantId).whereNull("deleted_at").forUpdate().first();
            if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
            const from = tenant.status as Status;
            const now = DateTime.utc();
            const actor = ctx.platformUser ? Number(ctx.platformUser.id) : null;

            if (command.action === "maintenance") {
                if (from !== "active") {
                    throw new PlatformError(409, "E_INVALID_TRANSITION", "Maintenance mode is only available for active shops", {
                        from,
                        to: from,
                    });
                }
                let until: DateTime | null = null;
                if (command.enabled && command.until) {
                    until = DateTime.fromISO(command.until, { zone: "utc" });
                    if (!until.isValid) {
                        throw new PlatformError(422, "E_VALIDATION", "`until` must be an ISO-8601 timestamp", { field: "until" });
                    }
                }
                await trx
                    .from("tenants")
                    .where("id", tenantId)
                    .update({
                        maintenance_mode: command.enabled,
                        maintenance_message: command.enabled ? (command.message ?? null) : null,
                        maintenance_until: command.enabled && until ? until.toSQL() : null,
                        updated_at: now.toSQL(),
                    });
                await trx.table("tenant_lifecycle_events").insert({
                    tenant_id: tenantId,
                    kind: command.enabled ? "maintenance_on" : "maintenance_off",
                    from_status: from,
                    to_status: from,
                    actor_platform_user_id: actor,
                    metadata: JSON.stringify(
                        command.enabled ? { message: command.message ?? null, until: until?.toISO() ?? null } : {},
                    ),
                    occurred_at: now.toSQL(),
                });
                await PlatformAudit.record(
                    ctx,
                    {
                        action: command.enabled ? "tenant.maintenance_on" : "tenant.maintenance_off",
                        entityKind: "tenant",
                        entityId: tenantId,
                        tenantId,
                        payload: { message: command.message ?? null, until: command.until ?? null },
                    },
                    trx,
                );
                return;
            }

            const rule = TRANSITIONS[command.action];
            if (!rule.from.includes(from)) {
                throw new PlatformError(409, "E_INVALID_TRANSITION", `Can't ${command.action} a shop that is ${from}`, {
                    from,
                    to: rule.to,
                });
            }
            if (command.action === "archive" && command.confirmSlug.trim().toLowerCase() !== String(tenant.slug)) {
                throw new PlatformError(422, "E_CONFIRM_MISMATCH", "Type the shop slug to confirm archiving", {
                    field: "confirm_slug",
                });
            }

            const patch: Record<string, unknown> = { status: rule.to, status_reason: command.reason, updated_at: now.toSQL() };
            if (rule.to === "suspended") patch.suspended_at = now.toSQL();
            if (rule.to === "active") patch.suspended_at = null;
            if (rule.to === "archived") patch.archived_at = now.toSQL();
            if (command.action === "unarchive") patch.archived_at = null;
            if (rule.to !== "active") {
                patch.maintenance_mode = false;
                patch.maintenance_message = null;
                patch.maintenance_until = null;
            }
            await trx.from("tenants").where("id", tenantId).update(patch);

            const reasonCode = "reasonCode" in command ? command.reasonCode : null;
            const metadata: Record<string, unknown> = {};
            if (command.action === "archive") {
                metadata.void_open_invoices = command.voidOpenInvoices === true;
                if (command.voidOpenInvoices) {
                    const { voided, kept } = await new InvoiceService().voidOpenForArchive(trx, tenantId, command.reason);
                    metadata.invoices_voided = voided;
                    metadata.invoices_kept_open = kept;
                }
            }
            if (tenant.maintenance_mode && rule.to !== "active") metadata.maintenance_cleared = true;
            await trx.table("tenant_lifecycle_events").insert({
                tenant_id: tenantId,
                kind: EVENT_KIND[command.action],
                from_status: from,
                to_status: rule.to,
                reason_code: reasonCode,
                reason: command.reason,
                actor_platform_user_id: actor,
                metadata: JSON.stringify(metadata),
                occurred_at: now.toSQL(),
            });
            if (command.action === "archive") {
                await new SubscriptionService().cancelForArchive(trx, tenantId, command.reason, actor);
            }
            if (command.action === "restore") {
                const resumed = await new SubscriptionService().resumeAfterSuspension(trx, tenantId, actor);
                if (resumed) metadata.billing_resumed_on = resumed;
            }
            await PlatformAudit.record(
                ctx,
                {
                    action: `tenant.${command.action}`,
                    entityKind: "tenant",
                    entityId: tenantId,
                    tenantId,
                    payload: { from, to: rule.to, reason_code: reasonCode, reason: command.reason, ...metadata },
                },
                trx,
            );
        });
        await invalidateTenantResolution();
        /** Suspended, archived or restored: no cached storefront page may outlive the status change. */
        await CacheInvalidation.tenantChanged(tenantId);
    }
}
