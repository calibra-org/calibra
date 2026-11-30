import vine from "@vinejs/vine";

import { DEAL_STATUSES } from "#services/merchandising/deal_rules";

/**
 * Deal write payloads. Shape checks live here; the cross-field rules (the product / variation
 * belonging to this shop, the deal price under the regular price, the window, overlapping deals,
 * a cap below what is already sold) are checked by `#services/merchandising/deal_admin_service` so
 * they answer with stable `rule` codes.
 */

const id = () => vine.number().withoutDecimals().min(1);
/** Rial minor units. */
const money = () => vine.number().withoutDecimals().min(1).max(Number.MAX_SAFE_INTEGER);
/** ISO-8601 instant (with offset or `Z`); parsed by the service. */
const timestamp = () => vine.string().trim().maxLength(40);
const count = () => vine.number().withoutDecimals().min(1).max(1_000_000);

/** `POST /api/v1/admin/deals` — a new deal joins the end of the deals list. */
export const adminDealCreateValidator = vine.compile(
    vine.object({
        product_id: id(),
        variation_id: id().nullable().optional(),
        deal_price: money(),
        starts_at: timestamp(),
        ends_at: timestamp(),
        quantity_cap: count().nullable().optional(),
        per_order_limit: count().nullable().optional(),
        is_active: vine.boolean().optional(),
    }),
);

/** `PATCH /api/v1/admin/deals/:id` — partial; the product and variation are fixed at creation. */
export const adminDealUpdateValidator = vine.compile(
    vine.object({
        deal_price: money().optional(),
        starts_at: timestamp().optional(),
        ends_at: timestamp().optional(),
        quantity_cap: count().nullable().optional(),
        per_order_limit: count().nullable().optional(),
        is_active: vine.boolean().optional(),
    }),
);

/** `GET /api/v1/admin/deals?status=…` — the deals list, optionally narrowed to one status. */
export const adminDealListValidator = vine.compile(
    vine.object({
        status: vine.enum([...DEAL_STATUSES, "all"] as const).optional(),
    }),
);

/** `POST /api/v1/admin/deals/reorder` — every deal, in its new order. */
export const adminDealReorderValidator = vine.compile(
    vine.object({
        ids: vine.array(id()).minLength(1).maxLength(2000).distinct(),
    }),
);

/**
 * `POST /api/v1/admin/deals/bulk` — several products with one shared window and price rule:
 * a fixed deal price, or a whole percent off each product's regular price. `dry_run` previews the
 * computed prices without writing.
 */
export const adminDealBulkValidator = vine.compile(
    vine.object({
        product_ids: vine.array(id()).minLength(1).maxLength(100).distinct(),
        pricing: vine.object({
            mode: vine.enum(["fixed", "percent_off"] as const),
            value: vine.number().withoutDecimals().min(1).max(Number.MAX_SAFE_INTEGER),
        }),
        starts_at: timestamp(),
        ends_at: timestamp(),
        quantity_cap: count().nullable().optional(),
        per_order_limit: count().nullable().optional(),
        dry_run: vine.boolean().optional(),
    }),
);
