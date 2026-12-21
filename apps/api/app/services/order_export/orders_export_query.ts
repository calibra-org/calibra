import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import { createHash } from "node:crypto";

import type { TableViewFilter, TableViewSort } from "#lib/table_view/types";
import Order from "#models/order";
import { listedOrders } from "#services/orders/listed_orders";
import { type AdminOrdersViewQuery, adminOrdersView } from "#table_views/admin/orders";

/** The validated `GET /admin/orders` payload (TableView grammar + the list's extras). */
export type OrdersExportQuery = AdminOrdersViewQuery & {
    q?: string;
    trashed?: boolean;
    country?: string[];
};

/**
 * JSON-safe snapshot of an {@link OrdersExportQuery}, persisted on `order_exports.query`. `sort`
 * becomes an ordered array because jsonb does not preserve object key order — and sort priority
 * IS the key order of the parsed map. `page` / `limit` are dropped: an export walks every page.
 */
export interface StoredOrdersExportQuery {
    filter: Record<string, TableViewFilter>;
    filterOr: Record<string, TableViewFilter>;
    sort: TableViewSort[];
    q: string | null;
    trashed: boolean;
    country: string[];
}

/** Rows fetched per page while walking the filtered view (sync download and queued job alike). */
export const ORDER_EXPORT_PAGE_SIZE = 500;

/**
 * Exports above this many matching orders are queued as a background job instead of downloading
 * synchronously. A mutable settings object (not a bare constant) so specs can lower the ceiling
 * without seeding twenty thousand orders.
 */
export const orderExportSettings = { syncMaxRows: 20_000 };

export function toStoredQuery(payload: OrdersExportQuery): StoredOrdersExportQuery {
    return {
        filter: { ...(payload.filter as Record<string, TableViewFilter> | undefined) },
        filterOr: { ...(payload.filterOr as Record<string, TableViewFilter> | undefined) },
        sort: Object.values((payload.sort ?? {}) as Record<string, TableViewSort>),
        q: payload.q ?? null,
        trashed: payload.trashed === true,
        country: payload.country ?? [],
    };
}

export function fromStoredQuery(stored: StoredOrdersExportQuery): OrdersExportQuery {
    const sort: Record<string, TableViewSort> = {};
    for (const entry of stored.sort ?? []) sort[entry.field] = entry;
    return {
        page: 1,
        limit: ORDER_EXPORT_PAGE_SIZE,
        filter: stored.filter ?? {},
        filterOr: stored.filterOr ?? {},
        sort,
        q: stored.q ?? undefined,
        trashed: stored.trashed === true ? true : undefined,
        country: stored.country ?? [],
    } as OrdersExportQuery;
}

/**
 * `sha256` over the canonical stored query + locale. Filter maps are key-sorted (their order is
 * meaningless); the sort array keeps its order (it is the priority). Two clicks on "Export" for
 * the same view and language hash identically — the idempotency key for queued exports.
 */
export function exportFingerprint(stored: StoredOrdersExportQuery, locale: string): string {
    const sortKeys = (map: Record<string, unknown>) =>
        Object.fromEntries(
            Object.keys(map)
                .sort()
                .map((key) => [key, map[key]]),
        );
    const canonical = JSON.stringify({
        filter: sortKeys(stored.filter),
        filterOr: sortKeys(stored.filterOr),
        sort: stored.sort,
        q: stored.q,
        trashed: stored.trashed,
        country: [...stored.country].sort(),
        locale,
    });
    return createHash("sha256").update(canonical).digest("hex");
}

/**
 * The pre-scoped builder both export paths hand to {@link adminOrdersView}: soft-delete scope,
 * the `q` needle (email / order number / id), the billing-country extra, and the relations the
 * CSV row needs.
 */
function baseQuery(payload: OrdersExportQuery): ModelQueryBuilderContract<typeof Order> {
    const builder = Order.query().apply(listedOrders);
    if (payload.trashed === true) builder.whereNotNull("orders.deleted_at");
    else builder.whereNull("orders.deleted_at");
    if (payload.q !== undefined) {
        const needle = `%${payload.q.toLowerCase()}%`;
        const numeric = Number(payload.q);
        builder.where((sub) => {
            sub.whereRaw("LOWER(COALESCE(orders.billing_email, '')) LIKE ?", [needle]);
            if (Number.isFinite(numeric)) sub.orWhere("orders.order_number", numeric).orWhere("orders.id", numeric);
        });
    }
    const countries = (payload.country ?? []).map((c) => c.toUpperCase()).filter((c) => c.length > 0);
    if (countries.length > 0) {
        builder.whereIn("orders.id", (sub) =>
            sub.select("order_id").from("order_addresses").where("kind", "billing").whereIn("country", countries),
        );
    }
    return builder.preload("lineItems").preload("couponLines").preload("billingAddress");
}

/** One page of the filtered view, plus the total match count. */
export async function fetchOrdersExportPage(
    payload: OrdersExportQuery,
    page: number,
): Promise<{ orders: Order[]; total: number; lastPage: number }> {
    const { data, meta } = await adminOrdersView.run<Order>(baseQuery(payload), {
        ...payload,
        page,
        limit: ORDER_EXPORT_PAGE_SIZE,
    });
    return { orders: data, total: meta.total, lastPage: meta.lastPage };
}
