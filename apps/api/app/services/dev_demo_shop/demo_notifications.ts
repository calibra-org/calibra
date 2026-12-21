import { DateTime } from "luxon";

import { MEMBER_ROLES } from "#authz/roles";
import { orderCustomerLabels } from "#services/notifications/order_customer_label";
import { currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";

export interface DemoNotificationResult {
    tenantId: number;
    created: number;
    skipped: boolean;
    reason?: string;
}

interface Draft {
    type: string;
    titleKey: string;
    bodyKey: string;
    params: Record<string, string | number>;
    entityKind: string;
    entityId: number;
    dedupeKey?: string;
    createdAt: DateTime;
}

/** Notifications newer than this stay unread; older ones read as if an admin opened them an hour later. */
const UNREAD_WINDOW_HOURS = 48;
const LOW_STOCK_DEFAULT_THRESHOLD = 3;

/**
 * LOCAL-DEV ONLY. Fills a demo shop's notification bell and notifications page from the shop's own
 * data, with the same type, keys, params and deep-link target each production producer writes
 * (`start/events.ts` order placed, `inventory_service` low stock, the review and return producers):
 * the latest orders, the products at or under their low-stock threshold, pending reviews and return
 * requests. Every live member gets their own copy, recent ones unread and older ones read.
 *
 * Idempotent: a shop that already has notifications is left alone unless `replace` is set, which
 * deletes them first.
 */
export async function seedDemoNotifications(
    tenantId: number,
    options: { replace?: boolean; orders?: number } = {},
): Promise<DemoNotificationResult> {
    let result: DemoNotificationResult = { tenantId, created: 0, skipped: true };
    await forEachTenant(async () => {
        result = await seedInTenant(tenantId, options.replace ?? false, options.orders ?? 30);
    }, tenantId);
    return result;
}

async function seedInTenant(tenantId: number, replace: boolean, orderCount: number): Promise<DemoNotificationResult> {
    const trx = currentTrx();
    const existing = await trx.from("admin_notifications").count("* as total").first();
    if (Number(existing?.total ?? 0) > 0) {
        if (!replace) return { tenantId, created: 0, skipped: true, reason: "the shop already has notifications" };
        await trx.from("admin_notifications").delete();
    }

    const members = await trx
        .from("users")
        .whereIn("role", [...MEMBER_ROLES])
        .whereNull("deleted_at")
        .select("id");
    if (members.length === 0) return { tenantId, created: 0, skipped: true, reason: "no members" };

    const drafts = [
        ...(await orderDrafts(trx, orderCount)),
        ...(await lowStockDrafts(trx)),
        ...(await reviewDrafts(trx)),
        ...(await returnDrafts(trx)),
    ];
    if (drafts.length === 0) return { tenantId, created: 0, skipped: true, reason: "no orders, stock, reviews or returns" };

    const now = DateTime.utc();
    const rows = members.flatMap((member) =>
        drafts.map((draft) => {
            const ageHours = now.diff(draft.createdAt, "hours").hours;
            const readAt = ageHours > UNREAD_WINDOW_HOURS ? draft.createdAt.plus({ hours: 1 }) : null;
            return {
                user_id: member.id,
                type: draft.type,
                title_key: draft.titleKey,
                body_key: draft.bodyKey,
                params: JSON.stringify(draft.params),
                entity_kind: draft.entityKind,
                entity_id: draft.entityId,
                dedupe_key: draft.dedupeKey ?? null,
                read_at: readAt?.toSQL() ?? null,
                created_at: draft.createdAt.toSQL(),
            };
        }),
    );
    for (let i = 0; i < rows.length; i += 500) await trx.table("admin_notifications").insert(rows.slice(i, i + 500));
    return { tenantId, created: rows.length, skipped: false };
}

type Trx = ReturnType<typeof currentTrx>;

async function orderDrafts(trx: Trx, limit: number): Promise<Draft[]> {
    const orders = await trx
        // oxlint-disable-next-line raayti/orders-listed-scope -- dev demo data; the importer makes no document orders
        .from("orders")
        .whereNull("deleted_at")
        .orderBy("created_at", "desc")
        .limit(limit)
        .select("id", "order_number", "created_at");
    const labels = await orderCustomerLabels(orders.map((o) => Number(o.id)));
    return orders.map((order) => ({
        type: "order.placed",
        titleKey: "notifications.order_placed.title",
        bodyKey: "notifications.order_placed.body",
        params: { number: String(order.order_number), customer: labels.get(Number(order.id)) ?? "" },
        entityKind: "order",
        entityId: Number(order.id),
        createdAt: toDateTime(order.created_at),
    }));
}

/**
 * One notification per product whose stock sits above zero and at or under its threshold (the shop
 * default when the item has none). The import stamps every item at once, so the crossings are spread
 * over the last five days instead (deterministic per product), newest first for the lowest stock.
 */
async function lowStockDrafts(trx: Trx): Promise<Draft[]> {
    const items = await trx
        .from("inventory_items as i")
        .join("products as p", "p.id", "i.product_id")
        .whereNull("p.deleted_at")
        .where("i.manage_stock", true)
        .where("i.stock_quantity", ">", 0)
        .whereRaw("i.stock_quantity <= coalesce(i.low_stock_threshold, ?)", [LOW_STOCK_DEFAULT_THRESHOLD])
        .orderBy("i.stock_quantity", "asc")
        .limit(12)
        .select("i.product_id", "i.stock_quantity", "i.low_stock_threshold", "i.updated_at");
    const seen = new Set<number>();
    const unique = items.filter((item) => {
        const id = Number(item.product_id);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
    const names = await productNames(
        trx,
        unique.map((item) => Number(item.product_id)),
    );
    const now = DateTime.utc();
    return unique.map((item, index) => ({
        type: "product.low_stock",
        titleKey: "notifications.low_stock.title",
        bodyKey: "notifications.low_stock.body",
        params: {
            product: names.get(Number(item.product_id)) ?? `#${item.product_id}`,
            stock: Number(item.stock_quantity),
            threshold: Number(item.low_stock_threshold ?? LOW_STOCK_DEFAULT_THRESHOLD),
        },
        entityKind: "product",
        entityId: Number(item.product_id),
        dedupeKey: `low_stock:product:${item.product_id}`,
        createdAt: now.minus({ hours: 2 + index * 9 + (Number(item.product_id) % 5) }),
    }));
}

async function reviewDrafts(trx: Trx): Promise<Draft[]> {
    const reviews = await trx
        .from("product_reviews")
        .where("status", "pending")
        .orderBy("created_at", "desc")
        .limit(15)
        .select("id", "reviewer_name", "rating", "created_at");
    return reviews.map((review) => ({
        type: "review.pending",
        titleKey: "notifications.review_pending.title",
        bodyKey: "notifications.review_pending.body",
        params: { reviewer: String(review.reviewer_name), rating: Number(review.rating) },
        entityKind: "review",
        entityId: Number(review.id),
        createdAt: toDateTime(review.created_at),
    }));
}

async function returnDrafts(trx: Trx): Promise<Draft[]> {
    const returns = await trx
        .from("return_requests as r")
        // oxlint-disable-next-line raayti/orders-listed-scope -- dev demo data; the importer makes no document orders
        .join("orders as o", "o.id", "r.order_id")
        .orderBy("r.created_at", "desc")
        .limit(15)
        .select("r.id", "r.return_number", "o.order_number", "r.created_at");
    return returns.map((row) => ({
        type: "return.requested",
        titleKey: "notifications.return_requested.title",
        bodyKey: "notifications.return_requested.body",
        params: { return_number: Number(row.return_number), order_number: Number(row.order_number) },
        entityKind: "return",
        entityId: Number(row.id),
        createdAt: toDateTime(row.created_at),
    }));
}

async function productNames(trx: Trx, ids: number[]): Promise<Map<number, string>> {
    if (ids.length === 0) return new Map();
    const rows = await trx.from("product_translations").whereIn("product_id", ids).select("product_id", "locale", "name");
    const names = new Map<number, string>();
    for (const row of rows) {
        const id = Number(row.product_id);
        if (row.locale === "fa" || !names.has(id)) names.set(id, String(row.name));
    }
    return names;
}

function toDateTime(value: unknown): DateTime {
    if (value instanceof Date) return DateTime.fromJSDate(value).toUTC();
    return DateTime.fromISO(String(value)).toUTC();
}
