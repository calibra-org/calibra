import type { HttpContext } from "@adonisjs/core/http";
import transmit from "@adonisjs/transmit/services/main";
import { DateTime } from "luxon";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import AdminNotification from "#models/admin_notification";
import { notificationChannel, type NotificationPushEvent } from "#services/notifications/admin_notifier";
import { orderCustomerLabels } from "#services/notifications/order_customer_label";
import { currentTenantId } from "#services/tenant_context";
import { adminNotificationsView } from "#table_views/admin/notifications";
import AdminNotificationTransformer, { type NotificationTranslator } from "#transformers/admin_notification_transformer";
import { collection, resource } from "#transformers/api_envelope";

const listValidator = adminNotificationsView.compileStrict({ defaultLimit: 20, maxLimit: 100 });

/**
 * The signed-in admin's own notification bell. Every query is pinned to `user_id = auth.user`
 * (on top of tenant RLS), so one admin can never read or mark another's notifications.
 */
export default class AdminNotificationsController {
    /**
     * GET /api/v1/admin/notifications — paginated, newest first; `meta.unread` is the badge count and
     * `meta.channel` the live-update channel (so the panel never has to know the tenant id).
     */
    async index(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const parsed = await listValidator.validate(ctx.request.qs());
        const builder = AdminNotification.query().where("user_id", Number(user.id));
        const { data: rows, meta } = await adminNotificationsView.run<AdminNotification>(builder, parsed);
        await this.resolveBlankCustomers(rows);
        const translate = this.translator(ctx);
        const { data } = await collection<unknown>(
            AdminNotificationTransformer.transform(rows, translate) as Parameters<typeof collection>[0],
        );
        return {
            data,
            meta: {
                ...meta,
                unread: await this.unreadCount(Number(user.id)),
                /** The Transmit channel this admin's bell subscribes to for live updates. */
                channel: notificationChannel(currentTenantId(), Number(user.id)),
            },
        };
    }

    /** GET /api/v1/admin/notifications/unread-count — cheap badge poll / post-push refresh. */
    async unread(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        return { data: { unread: await this.unreadCount(Number(user.id)) } };
    }

    /** POST /api/v1/admin/notifications/:id/read — idempotent; keeps the first `read_at`. */
    async markRead(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const row = await AdminNotification.query().where("id", Number(ctx.params.id)).where("user_id", Number(user.id)).first();
        if (row === null) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.notifications.not_found", {}, "Notification not found"),
            );
        }
        if (row.readAt === null) {
            row.readAt = DateTime.utc();
            await row.save();
            await this.pushRead(Number(user.id));
        }
        await this.resolveBlankCustomers([row]);
        return resource(AdminNotificationTransformer.transform(row, this.translator(ctx)) as Parameters<typeof resource>[0]);
    }

    /** POST /api/v1/admin/notifications/read-all — marks every unread row read; returns how many. */
    async markAllRead(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const updated = await AdminNotification.query()
            .where("user_id", Number(user.id))
            .whereNull("read_at")
            .update({ read_at: DateTime.utc().toSQL() });
        const count = Array.isArray(updated) ? Number(updated[0] ?? 0) : Number(updated);
        if (count > 0) await this.pushRead(Number(user.id));
        return { data: { updated: count } };
    }

    /**
     * Order notifications written before the "placed by" label was resolved stored the billing
     * email, which is blank for phone-only and guest checkouts. Fill those in memory (never saved)
     * from the order itself, in one batch; a still-blank label renders as "Guest".
     */
    private async resolveBlankCustomers(rows: AdminNotification[]): Promise<void> {
        const blank = rows.filter(
            (row) => row.type === "order.placed" && row.entityId !== null && String(row.params?.customer ?? "").trim() === "",
        );
        if (blank.length === 0) return;
        const labels = await orderCustomerLabels(blank.map((row) => Number(row.entityId)));
        for (const row of blank) {
            const label = labels.get(Number(row.entityId));
            if (label) row.params = { ...row.params, customer: label };
        }
    }

    private async unreadCount(userId: number): Promise<number> {
        const [row] = await AdminNotification.query().where("user_id", userId).whereNull("read_at").count("* as total");
        return Number((row as unknown as { $extras: { total: string | number } }).$extras.total ?? 0);
    }

    /** Lets the admin's other open tabs drop their badge too. */
    private async pushRead(userId: number) {
        transmit.broadcast(notificationChannel(currentTenantId(), userId), {
            type: "read",
            unread: await this.unreadCount(userId),
        } satisfies NotificationPushEvent as never);
    }

    private translator(ctx: HttpContext): NotificationTranslator {
        return (key, params) => ctx.i18n.t(`messages.${key}`, params, key);
    }
}
