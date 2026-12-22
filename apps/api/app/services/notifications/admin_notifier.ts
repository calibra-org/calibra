import logger from "@adonisjs/core/services/logger";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import transmit from "@adonisjs/transmit/services/main";

import { MEMBER_ROLES, type MemberRole, ROLE_RANK } from "#authz/roles";
import AdminNotification, { type NotificationParams } from "#models/admin_notification";
import User from "#models/user";
import { onCommit } from "#services/cache_invalidation";
import { maybeTenantContext } from "#services/tenant_context";

/** Every notification kind the panel knows how to render and deep-link. */
export type AdminNotificationType =
    | "order.placed"
    | "product.low_stock"
    | "import.finished"
    | "export.finished"
    | "review.pending"
    | "return.requested"
    /** AI connections and approvals (`docs/mcp.md` §3.4, §7.8); the dashboard maps them to `/ai`. */
    | "ai.connected"
    | "ai.approval_requested"
    | "ai.approval_decided"
    | "ai.connection_revoked"
    | "ai.personal_token_created"
    | "ai.budget_hit"
    /** Raayti Support (`docs/support.md` §2 "Notifications for the requester"); the dashboard maps them to the ticket. */
    | "support.replied"
    | "support.awaiting_you"
    | "support.solved"
    | "support.incident_update"
    | "support.feature_shipped"
    /** Sales invoices (`docs/invoices.md` §10): paid by the customer, or blocked by a product that ran out. */
    | "sales_invoice.paid"
    | "sales_invoice.stock_blocked";

export interface NotifyInput {
    type: AdminNotificationType;
    /** i18n key under `messages.notifications.*` for the title (rendered per reader locale). */
    titleKey: string;
    bodyKey?: string | null;
    params?: NotificationParams;
    entityKind?:
        | "order"
        | "product"
        | "review"
        | "return"
        | "product_import"
        | "product_export"
        | "order_export"
        | "ai_grant"
        | "ai_plan"
        | "support_ticket"
        | "support_incident"
        | "sales_invoice"
        | null;
    entityId?: bigint | number | null;
    /** Skips recipients who still have an unread notification with this key. */
    dedupeKey?: string | null;
    /** Recipients; defaults to every live member of the current shop at or above `minRole`. */
    userIds?: readonly (bigint | number)[];
    /**
     * The lowest role that receives the default fan-out (default `staff`: every member). Billing and
     * subscription kinds use `owner`.
     */
    minRole?: MemberRole;
}

/** The Transmit channel one admin's bell listens on. Tenant + user scoped (see `start/transmit.ts`). */
export function notificationChannel(tenantId: bigint | number, userId: bigint | number): string {
    return `notifications/${tenantId}/${userId}`;
}

/** Live-push payload: a nudge to refetch, never the notification itself (the API stays the source). */
export interface NotificationPushEvent {
    /** `changed`: what a listed notification is about moved on (an order got paid). */
    type: "created" | "read" | "changed";
}

/**
 * Nudges these members' bells once the current transaction commits (at once outside one): a nudge
 * sent earlier makes the panel refetch before the row exists, and it then shows nothing new.
 */
export function nudgeBells(userIds: readonly (bigint | number)[], type: NotificationPushEvent["type"]): void {
    const ctx = maybeTenantContext();
    if (ctx === undefined || userIds.length === 0) return;
    const { tenantId } = ctx;
    onCommit(() => {
        for (const userId of userIds) {
            transmit.broadcast(notificationChannel(tenantId, userId), { type } satisfies NotificationPushEvent as never);
        }
    }, ctx.trx);
}

/** Tells everyone whose bell lists this order that it changed. Never throws, like {@link notifyAdmins}. */
export async function nudgeOrderBells(orderId: bigint | number): Promise<void> {
    const ctx = maybeTenantContext();
    if (ctx === undefined) return;
    try {
        const rows = await ctx.trx.transaction((client) =>
            AdminNotification.query({ client })
                .where("type", "order.placed")
                .where("entity_id", Number(orderId))
                .select("user_id"),
        );
        nudgeBells([...new Set(rows.map((row) => Number(row.userId)))], "changed");
    } catch (error) {
        logger.warn({ err: error, orderId: Number(orderId) }, "admin_notification_nudge_failed");
    }
}

/**
 * Writes one notification row per recipient member in the current shop (RLS-scoped, so a producer
 * can only ever reach its own shop's team) and nudges each recipient's bell over Transmit. Only live
 * memberships receive it, so a removed member stops getting notifications at once.
 *
 * Producers call this from request handlers, domain-event listeners and background jobs. It never
 * throws: a notification is a side channel, and failing an order placement or an import because the
 * bell couldn't be updated would be absurd — errors are logged and swallowed. The writes run in a
 * SAVEPOINT on the caller's tenant transaction, so a failed insert can't poison (abort) the
 * surrounding request transaction either.
 */
export async function notifyAdmins(input: NotifyInput): Promise<number> {
    const ctx = maybeTenantContext();
    if (ctx === undefined) return 0;
    try {
        const recipients = await ctx.trx.transaction((savepoint) => write(savepoint, input));
        nudgeBells(recipients, "created");
        return recipients.length;
    } catch (error) {
        logger.warn({ err: error, type: input.type }, "admin_notification_write_failed");
        return 0;
    }
}

async function write(client: TransactionClientContract, input: NotifyInput): Promise<number[]> {
    let recipients = input.userIds?.map(Number) ?? null;
    if (recipients === null) {
        const min = input.minRole ?? "staff";
        const roles = MEMBER_ROLES.filter((role) => ROLE_RANK[role] >= ROLE_RANK[min]);
        const members = await User.query({ client }).whereIn("role", roles).whereNull("deleted_at").select("id");
        recipients = members.map((u) => Number(u.id));
    }
    if (recipients.length === 0) return [];

    if (input.dedupeKey) {
        const pending = await AdminNotification.query({ client })
            .whereIn("user_id", recipients)
            .where("dedupe_key", input.dedupeKey)
            .whereNull("read_at")
            .select("user_id");
        const skip = new Set(pending.map((row) => Number(row.userId)));
        recipients = recipients.filter((id) => !skip.has(id));
        if (recipients.length === 0) return [];
    }

    await AdminNotification.createMany(
        recipients.map((userId) => ({
            userId,
            type: input.type,
            titleKey: input.titleKey,
            bodyKey: input.bodyKey ?? null,
            params: input.params ?? {},
            entityKind: input.entityKind ?? null,
            entityId: input.entityId === null || input.entityId === undefined ? null : Number(input.entityId),
            dedupeKey: input.dedupeKey ?? null,
        })),
        { client },
    );
    return recipients;
}
