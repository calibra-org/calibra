import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import { escapeLike, foldSearchText, SEARCH_DROP, SEARCH_FOLD } from "@raayti/links";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { withoutField } from "#lib/table_view/without_field";
import AdminNotification from "#models/admin_notification";
import { notificationChannel, nudgeBells } from "#services/notifications/admin_notifier";
import { ordersNeedingAttention } from "#services/notifications/order_attention";
import { orderCustomerLabels } from "#services/notifications/order_customer_label";
import { currentTenantId } from "#services/tenant_context";
import { adminNotificationsView } from "#table_views/admin/notifications";
import AdminNotificationTransformer, { type NotificationTranslator } from "#transformers/admin_notification_transformer";
import { collection, resource } from "#transformers/api_envelope";

/** `q`: words to find in what a notification names (an order number, a customer, a product, an app). */
const searchExtras = { q: vine.string().trim().maxLength(120).optional() };

const listValidator = adminNotificationsView.compileStrict({ extras: searchExtras, defaultLimit: 20, maxLimit: 100 });

/** `GET …/counts`: the list's filters (type, search); the read state is the tabs' own split. */
const countsValidator = adminNotificationsView.compileStrict({ extras: searchExtras });

const FOLD_FROM = SEARCH_FOLD.from + SEARCH_DROP;

/**
 * Narrow to notifications whose stored parameters hold every word of `q` (folded like every
 * other admin search). Titles are rendered from the type at read time, so the parameters are
 * what a notification is about: the order number, the customer, the product, the app.
 */
function whereMatches(builder: ModelQueryBuilderContract<typeof AdminNotification>, q: string | undefined): void {
    const words = foldSearchText(q ?? "")
        .split(/\s+/)
        .filter((word) => word.length > 0)
        .slice(0, 8);
    for (const word of words) {
        builder.whereRaw(`translate(lower(params::text), ?, ?) like ?`, [FOLD_FROM, SEARCH_FOLD.to, `%${escapeLike(word)}%`]);
    }
}

/** The most rows one bulk call touches (two full pages of the notifications page). */
export const NOTIFICATION_BULK_MAX = 200;

const bulkValidator = vine.compile(
    vine.object({
        action: vine.enum(["read", "unread", "delete"] as const),
        ids: vine.array(vine.number().withoutDecimals().positive()).minLength(1).maxLength(NOTIFICATION_BULK_MAX).distinct(),
    }),
);

/**
 * The signed-in admin's own notifications (the bell and the notifications page). Every query is pinned to `user_id = auth.user`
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
        whereMatches(builder, parsed.q);
        const { data: rows, meta } = await adminNotificationsView.run<AdminNotification>(builder, parsed);
        await this.resolveBlankCustomers(rows);
        const translate = this.translator(ctx);
        const { data } = await collection<unknown>(
            AdminNotificationTransformer.transform(rows, translate, await this.attention(rows, Number(user.id))) as Parameters<
                typeof collection
            >[0],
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

    /**
     * GET /api/v1/admin/notifications/counts — the notifications page's tabs: `all`, `unread` and
     * `read`, under the list's other filters (`filter[]=type:in:…`), never its read-state filter.
     */
    async counts(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const parsed = await countsValidator.validate(ctx.request.qs());
        const builder = AdminNotification.query().where("user_id", Number(user.id));
        whereMatches(builder, parsed.q);
        const [row] = (await adminNotificationsView
            .applyFilters(builder, withoutField(parsed, "read_at"))
            .select(db.raw("count(*) as all_count"), db.raw("count(*) filter (where read_at is null) as unread_count"))
            .pojo()) as { all_count: string | number; unread_count: string | number }[];
        const all = Number(row?.all_count ?? 0);
        const unread = Number(row?.unread_count ?? 0);
        return { data: { all, unread, read: all - unread } };
    }

    /**
     * POST /api/v1/admin/notifications/bulk — `read`, `unread` or `delete` on the caller's own rows
     * among `ids` (anyone else's id is skipped, never an error that would confirm it exists). A
     * read keeps the first `read_at`; `updated` counts only rows that changed.
     */
    async bulk(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const { action, ids } = await ctx.request.validateUsing(bulkValidator);
        const own = () => AdminNotification.query().where("user_id", Number(user.id)).whereIn("id", ids);
        let changed: number | number[];
        if (action === "delete") changed = await own().delete();
        else if (action === "read") changed = await own().whereNull("read_at").update({ read_at: DateTime.utc().toSQL() });
        else changed = await own().whereNotNull("read_at").update({ read_at: null });
        const updated = Array.isArray(changed) ? Number(changed[0] ?? 0) : Number(changed);
        if (updated > 0) this.pushRead(Number(user.id));
        return { data: { action, updated } };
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
            this.pushRead(Number(user.id));
        }
        await this.resolveBlankCustomers([row]);
        const attention = await this.attention([row], Number(user.id));
        return resource(
            AdminNotificationTransformer.transform(row, this.translator(ctx), attention) as Parameters<typeof resource>[0],
        );
    }

    /** POST /api/v1/admin/notifications/read-all — marks every unread row read; returns how many. */
    async markAllRead(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const updated = await AdminNotification.query()
            .where("user_id", Number(user.id))
            .whereNull("read_at")
            .update({ read_at: DateTime.utc().toSQL() });
        const count = Array.isArray(updated) ? Number(updated[0] ?? 0) : Number(updated);
        if (count > 0) this.pushRead(Number(user.id));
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

    /** The orders among `rows` this reader can act on (see {@link ordersNeedingAttention}). */
    private attention(rows: AdminNotification[], userId: number): Promise<Set<number>> {
        const ids = rows.filter((row) => row.type === "order.placed" && row.entityId !== null).map((row) => Number(row.entityId));
        return ordersNeedingAttention(ids, userId);
    }

    private async unreadCount(userId: number): Promise<number> {
        const [row] = await AdminNotification.query().where("user_id", userId).whereNull("read_at").count("* as total");
        return Number((row as unknown as { $extras: { total: string | number } }).$extras.total ?? 0);
    }

    /** Lets the admin's other open tabs drop their badge too. */
    private pushRead(userId: number): void {
        nudgeBells([userId], "read");
    }

    private translator(ctx: HttpContext): NotificationTranslator {
        return (key, params) => ctx.i18n.t(`messages.${key}`, params, key);
    }
}
