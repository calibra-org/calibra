import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import Order from "#models/order";
import { recordAudit } from "#services/admin_audit_log_service";
import { ORDER_CSV_COLUMNS, orderToCsvRow, toCsvLines, UTF8_BOM } from "#services/order_export/orders_csv";
import { type AdminOrdersViewQuery, adminOrdersView } from "#table_views/admin/orders";
import { adminOrderListValidator } from "#validators/admin/order_validator";

/** Rows fetched per page while walking the filtered view. */
const PAGE_SIZE = 500;
/**
 * Synchronous export ceiling. Above it the response is truncated and flagged with
 * `X-Export-Truncated: true` + `X-Export-Total` so the panel can tell the operator to narrow the
 * filter; a queued export (like the product exporter) is the follow-up for bigger shops.
 */
export const ORDER_EXPORT_MAX_ROWS = 20_000;

/**
 * `GET /api/v1/admin/orders/export` — the CURRENT filtered orders view as a CSV download. Accepts
 * exactly the list endpoint's query grammar (`filter[]` / `filterOr[]` / `sort[]` + `q`, `trashed`,
 * `country`), so the panel forwards the URL it already builds; `page` / `limit` are ignored — the
 * whole filtered set is exported. UTF-8 with a BOM so Excel renders Persian correctly.
 */
export default class AdminOrderExportsController {
    async csv(ctx: HttpContext) {
        const payload = (await ctx.request.validateUsing(adminOrderListValidator)) as AdminOrdersViewQuery & {
            q?: string;
            trashed?: boolean;
            country?: string[];
        };

        const base = () => {
            const builder = Order.query();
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
        };

        const statusLabel = (status: string) => ctx.i18n.t(`messages.order.status.${status}`, {}, status);
        const rows: ReturnType<typeof orderToCsvRow>[] = [];
        let total = 0;
        for (let page = 1; rows.length < ORDER_EXPORT_MAX_ROWS; page++) {
            const { data, meta } = await adminOrdersView.run<Order>(base(), { ...payload, page, limit: PAGE_SIZE });
            total = meta.total;
            for (const order of data) {
                if (rows.length >= ORDER_EXPORT_MAX_ROWS) break;
                rows.push(orderToCsvRow(order, statusLabel));
            }
            if (page >= meta.lastPage || data.length === 0) break;
        }

        await recordAudit({
            ctx,
            action: "orders.exported",
            entityKind: "order",
            entityId: null,
            payload: { rows: rows.length, total, filter: payload.filter ?? [], q: payload.q ?? null },
        });

        const stamp = DateTime.utc().toFormat("yyyyLLdd-HHmm");
        ctx.response.header("Content-Type", "text/csv; charset=utf-8");
        ctx.response.header("Content-Disposition", `attachment; filename="orders-${stamp}.csv"`);
        ctx.response.header("X-Export-Total", String(total));
        ctx.response.header("X-Export-Truncated", String(rows.length < total));
        return UTF8_BOM + toCsvLines(ORDER_CSV_COLUMNS, rows);
    }
}
