import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { revokeShopGrantsInTrx } from "#services/ai/grant_revocation";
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

/**
 * Why the system (not an operator) put a shop in maintenance, stamped on `tenants.attributes.pause`
 * (`tenants` has no reason column). `signup_review` is set by a review-mode signup, `trial_expired`
 * by the trial lifecycle job. An operator's own maintenance carries no pause.
 */
export type PauseReason = "signup_review" | "trial_expired";

/** `tenants.attributes.pause` as the system writes it. */
export interface PauseStamp {
    reason: PauseReason;
    at: string;
}

/** Reads `attributes.pause` off a tenant row, or `null` when there is none or it is malformed. */
export function pauseOf(attributes: unknown): PauseStamp | null {
    const raw = typeof attributes === "string" ? safeJson(attributes) : attributes;
    const pause = (raw as { pause?: unknown } | null)?.pause as Partial<PauseStamp> | undefined;
    if (!pause || (pause.reason !== "signup_review" && pause.reason !== "trial_expired")) return null;
    return { reason: pause.reason, at: typeof pause.at === "string" ? pause.at : "" };
}

function safeJson(raw: string): unknown {
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

export type LifecycleCommand =
    | { action: "suspend"; reasonCode: ReasonCode; reason: string }
    | { action: "restore"; reason: string }
    | { action: "archive"; reasonCode: ReasonCode; reason: string; confirmSlug: string; voidOpenInvoices?: boolean }
    | { action: "unarchive"; reason: string }
    | {
          action: "maintenance";
          enabled: boolean;
          message?: string | null;
          until?: string | null;
          /**
           * System pauses only. Turning on with `pause` stamps `attributes.pause` and is a no-op
           * when the shop is already in maintenance (another pause is never overwritten). Turning off
           * with `pause` lifts only a pause with that reason and is a no-op otherwise. Without it,
           * turning off (an operator's click) clears any pause.
           */
          pause?: PauseReason;
      };

/**
 * Who changes the lifecycle when it is not a console operator: the shop's own owner closing it from
 * the admin (`POST /admin/shop/close`, `docs/multi-workspace.md` §4.2). Recorded on the lifecycle
 * event's metadata and the audit payload (`actor_platform_user_id` stays empty).
 */
export interface OwnerActor {
    kind: "owner";
    userId: number;
    accountId: number;
}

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
    /**
     * Applies `command`; `ctx: null` is the system actor (the trial job, a payment's lift hook), audited
     * like `PlatformAudit.record(null, …)`. `owner` names the shop owner when the shop's own owner
     * closes it from the admin. Resolves `false` when a system pause had nothing to do.
     */
    async transition(ctx: HttpContext | null, tenantId: number, command: LifecycleCommand, owner?: OwnerActor): Promise<boolean> {
        const changed = await admin().transaction(async (trx) => {
            const tenant = await trx.from("tenants").where("id", tenantId).whereNull("deleted_at").forUpdate().first();
            if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
            const from = tenant.status as Status;
            const now = DateTime.utc();
            const actor = ctx?.platformUser ? Number(ctx.platformUser.id) : null;

            if (command.action === "maintenance") {
                if (from !== "active") {
                    throw new PlatformError(409, "E_INVALID_TRANSITION", "Maintenance mode is only available for active shops", {
                        from,
                        to: from,
                    });
                }
                if (command.pause) {
                    const current = pauseOf(tenant.attributes);
                    if (command.enabled && tenant.maintenance_mode) return false;
                    if (!command.enabled && (!tenant.maintenance_mode || current?.reason !== command.pause)) return false;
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
                        ...pausePatch(trx, command.enabled, command.pause, Boolean(tenant.maintenance_mode), now),
                    });
                await trx.table("tenant_lifecycle_events").insert({
                    tenant_id: tenantId,
                    kind: command.enabled ? "maintenance_on" : "maintenance_off",
                    from_status: from,
                    to_status: from,
                    actor_platform_user_id: actor,
                    metadata: JSON.stringify({
                        ...(command.enabled ? { message: command.message ?? null, until: until?.toISO() ?? null } : {}),
                        ...(command.pause ? { reason: command.pause } : {}),
                    }),
                    occurred_at: now.toSQL(),
                });
                await PlatformAudit.record(
                    ctx,
                    {
                        action: command.enabled ? "tenant.maintenance_on" : "tenant.maintenance_off",
                        entityKind: "tenant",
                        entityId: tenantId,
                        tenantId,
                        payload: {
                            message: command.message ?? null,
                            until: command.until ?? null,
                            ...(command.pause ? { pause_reason: command.pause } : {}),
                        },
                    },
                    trx,
                );
                return true;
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
            if (owner) metadata.actor = { kind: "owner", user_id: owner.userId, account_id: owner.accountId };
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
                await revokeShopGrantsInTrx(trx, tenantId, "shop_closed");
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
            return true;
        });
        if (!changed) return false;
        await invalidateTenantResolution();
        /** Suspended, archived or restored: no cached storefront page may outlive the status change. */
        await CacheInvalidation.tenantChanged(tenantId);
        return true;
    }
}

/**
 * The `attributes` change a maintenance flip carries: a system pause stamps `attributes.pause`, any
 * turn-off drops it, and an operator turning maintenance on over a shop that was open drops a stale one.
 * An operator editing an existing maintenance (already on) keeps whatever pause is there.
 */
function pausePatch(
    trx: TransactionClientContract,
    enabled: boolean,
    pause: PauseReason | undefined,
    wasOn: boolean,
    now: DateTime,
): Record<string, unknown> {
    if (enabled && pause) {
        return {
            attributes: trx.raw("COALESCE(attributes, '{}'::jsonb) || ?::jsonb", [
                JSON.stringify({ pause: { reason: pause, at: now.toISO() } }),
            ]),
        };
    }
    if (!enabled || !wasOn) return { attributes: trx.raw("COALESCE(attributes, '{}'::jsonb) - 'pause'") };
    return {};
}
