import logger from "@adonisjs/core/services/logger";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import transmit from "@adonisjs/transmit/services/main";

import AdminNotification, { type NotificationParams } from "#models/admin_notification";
import User from "#models/user";
import { maybeTenantContext } from "#services/tenant_context";

/** Every notification kind the panel knows how to render and deep-link. */
export type AdminNotificationType =
    | "order.placed"
    | "product.low_stock"
    | "import.finished"
    | "export.finished"
    | "review.pending"
    | "return.requested";

export interface NotifyInput {
    type: AdminNotificationType;
    /** i18n key under `messages.notifications.*` for the title (rendered per reader locale). */
    titleKey: string;
    bodyKey?: string | null;
    params?: NotificationParams;
    entityKind?: "order" | "product" | "review" | "return" | "product_import" | "product_export" | "order_export" | null;
    entityId?: bigint | number | null;
    /** Skips recipients who still have an unread notification with this key. */
    dedupeKey?: string | null;
    /** Recipients; defaults to every active admin of the current shop. */
    userIds?: readonly (bigint | number)[];
}

/** The Transmit channel one admin's bell listens on. Tenant + user scoped (see `start/transmit.ts`). */
export function notificationChannel(tenantId: bigint | number, userId: bigint | number): string {
    return `notifications/${tenantId}/${userId}`;
}

/** Live-push payload: a nudge to refetch, never the notification itself (the API stays the source). */
export interface NotificationPushEvent {
    type: "created" | "read";
    unread?: number;
}

/**
 * Writes one notification row per recipient admin in the current shop (RLS-scoped, so a producer
 * can only ever reach its own shop's owners) and nudges each recipient's bell over Transmit.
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
        for (const userId of recipients) {
            transmit.broadcast(notificationChannel(ctx.tenantId, userId), {
                type: "created",
            } satisfies NotificationPushEvent as never);
        }
        return recipients.length;
    } catch (error) {
        logger.warn({ err: error, type: input.type }, "admin_notification_write_failed");
        return 0;
    }
}

async function write(client: TransactionClientContract, input: NotifyInput): Promise<number[]> {
    let recipients = input.userIds?.map(Number) ?? null;
    if (recipients === null) {
        const admins = await User.query({ client }).where("role", "admin").whereNull("deleted_at").select("id");
        recipients = admins.map((u) => Number(u.id));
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
