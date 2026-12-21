import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import type { DatabaseQueryBuilderContract } from "@adonisjs/lucid/types/querybuilder";
import vine from "@vinejs/vine";
import { createHash } from "node:crypto";

import { AiErrors } from "#exceptions/ai_error";
import { canonicalJson } from "#services/ai/plan_hash";
import { type CustomerExportQuery, EXPORT_FIELDS, type ExportField } from "#services/ai/plan_types";
import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { foldSearchText } from "#services/search/text";

/**
 * The customer export behind `customers_export_preview` / `customers_export_fetch` (`docs/mcp.md`
 * §4.6, §5.5): the canonical filter the plan stores, the count at creation and approval, and one
 * server-side keyset page that projects **only** the approved fields. Nothing the model sends after
 * creation selects the filter, the fields, the page or the cursor.
 */

/** Orders that count toward a customer's order count (as `customer_stats_service`). */
const COUNTED_STATUSES = ["pending", "on_hold", "processing", "completed", "refunded"] as const;
/** Orders whose total counts as spent. */
const PAID_STATUSES = ["processing", "completed", "refunded"] as const;

/** The wire status of a customer → `customers.status` (`blocked` is stored as `suspended`). */
const STATUS_COLUMN = { active: "active", blocked: "suspended" } as const;

const isoDate = vine
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/);

/** `CustomerExportQuery` + `ExportField[]` of `POST /mcp/plans` (`kind: customer_export`). */
export const customerExportInputValidator = vine.compile(
    vine.object({
        query: vine.object({
            q: vine.string().trim().minLength(1).maxLength(200).optional(),
            tag_ids: vine.array(vine.number().withoutDecimals().positive()).maxLength(50).optional(),
            segment_id: vine.number().withoutDecimals().positive().optional(),
            status: vine.enum(["active", "blocked"] as const).optional(),
            has_orders: vine.boolean().optional(),
            created_from: isoDate.clone().optional(),
            created_to: isoDate.clone().optional(),
        }),
        fields: vine.array(vine.enum(EXPORT_FIELDS)).minLength(1).maxLength(EXPORT_FIELDS.length).distinct(),
    }),
);

/**
 * The canonical form of an export filter: keys sorted (by {@link canonicalJson}), `q` folded, id
 * arrays sorted and de-duplicated, unset members dropped. Saved segments are per-member dashboard
 * filters with no server-side resolver yet, so `segment_id` is refused.
 */
export function canonicalExportQuery(query: CustomerExportQuery): CustomerExportQuery {
    if (query.segment_id !== undefined) throw AiErrors.fieldForbidden("query.segment_id", "unsupported");
    const out: CustomerExportQuery = {};
    if (query.q !== undefined) {
        const folded = foldSearchText(query.q);
        if (folded !== "") out.q = folded;
    }
    if (query.tag_ids?.length) out.tag_ids = [...new Set(query.tag_ids)].sort((a, b) => a - b);
    if (query.status !== undefined) out.status = query.status;
    if (query.has_orders !== undefined) out.has_orders = query.has_orders;
    if (query.created_from !== undefined) out.created_from = query.created_from;
    if (query.created_to !== undefined) out.created_to = query.created_to;
    return out;
}

/** `export_query_sha256`. */
export function exportQueryHash(query: CustomerExportQuery): string {
    return createHash("sha256").update(canonicalJson(query), "utf8").digest("hex");
}

/** Fields in the canonical (catalog) order. */
export function canonicalExportFields(fields: readonly ExportField[]): ExportField[] {
    return EXPORT_FIELDS.filter((field) => fields.includes(field));
}

/** The customers `query` selects, as the customers screens see them (shoppers and guests only). */
function matching(trx: TransactionClientContract, query: CustomerExportQuery): DatabaseQueryBuilderContract {
    const builder = trx
        .from("customers")
        .whereNull("customers.deleted_at")
        .where((q) =>
            q
                .whereNull("customers.user_id")
                .orWhereExists((user) =>
                    user.from("users").whereRaw("users.id = customers.user_id").where("users.role", "customer"),
                ),
        );
    if (query.q !== undefined) {
        const needle = `%${query.q.toLowerCase()}%`;
        builder.where((q) =>
            q
                .whereRaw("LOWER(customers.first_name || ' ' || customers.last_name) LIKE ?", [needle])
                .orWhereRaw("COALESCE(customers.phone, '') LIKE ?", [needle])
                .orWhereExists((user) =>
                    user
                        .from("users")
                        .whereRaw("users.id = customers.user_id")
                        .whereRaw("LOWER(users.email::text) LIKE ?", [needle]),
                ),
        );
    }
    if (query.tag_ids?.length) {
        const ids = query.tag_ids;
        builder.whereExists((sub) =>
            sub.from("customer_tag_pivot").whereRaw("customer_tag_pivot.customer_id = customers.id").whereIn("tag_id", ids),
        );
    }
    if (query.status !== undefined) builder.where("customers.status", STATUS_COLUMN[query.status]);
    if (query.has_orders !== undefined) {
        const orders = (sub: DatabaseQueryBuilderContract) =>
            sub
                .from("orders")
                .whereRaw("orders.customer_id = customers.id")
                .whereRaw(ORDER_LISTED_SQL)
                .whereIn("orders.status", [...COUNTED_STATUSES]);
        if (query.has_orders) builder.whereExists(orders);
        else builder.whereNotExists(orders);
    }
    if (query.created_from !== undefined) builder.where("customers.created_at", ">=", `${query.created_from}T00:00:00+03:30`);
    if (query.created_to !== undefined) {
        builder.whereRaw("customers.created_at < (?::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran'", [query.created_to]);
    }
    return builder;
}

/** How many customers `query` selects now. */
export async function countExport(trx: TransactionClientContract, query: CustomerExportQuery): Promise<number> {
    const row = (await matching(trx, query).count("* as count").first()) as { count: string | number } | null;
    return Number(row?.count ?? 0);
}

export type ExportRow = Partial<Record<ExportField, unknown>> & { id: number };

/** Each extra the projection needs, keyed by customer id. */
async function extras(
    trx: TransactionClientContract,
    ids: number[],
    fields: readonly ExportField[],
): Promise<{
    email: Map<number, string | null>;
    address: Map<number, { address: string; city: string }>;
    stats: Map<number, { orders: number; spent: number }>;
    tags: Map<number, string[]>;
}> {
    const out = { email: new Map(), address: new Map(), stats: new Map(), tags: new Map() } as Awaited<ReturnType<typeof extras>>;
    if (ids.length === 0) return out;
    if (fields.includes("email")) {
        const rows = (await trx
            .from("customers")
            .leftJoin("users", "users.id", "customers.user_id")
            .whereIn("customers.id", ids)
            .select("customers.id", "users.email")) as Array<{ id: number | string; email: string | null }>;
        for (const row of rows) out.email.set(Number(row.id), row.email ?? null);
    }
    if (fields.includes("address") || fields.includes("city")) {
        const rows = (await trx
            .from("customer_addresses")
            .whereIn("customer_id", ids)
            .orderBy("is_default", "desc")
            .orderBy("id", "asc")
            .select("customer_id", "address_line_1", "address_line_2", "city")) as Array<{
            customer_id: number | string;
            address_line_1: string;
            address_line_2: string | null;
            city: string;
        }>;
        for (const row of rows) {
            const id = Number(row.customer_id);
            if (out.address.has(id)) continue;
            const address = [row.address_line_1, row.address_line_2].filter((part) => part && part.trim() !== "").join("، ");
            out.address.set(id, { address, city: row.city });
        }
    }
    if (fields.includes("orders_count") || fields.includes("total_spent")) {
        const rows = (await trx
            .from("orders")
            .whereRaw(ORDER_LISTED_SQL)
            .whereIn("customer_id", ids)
            .groupBy("customer_id")
            .select("customer_id")
            .select(
                trx.raw(`COUNT(*) FILTER (WHERE status IN (${COUNTED_STATUSES.map(() => "?").join(",")})) AS orders`, [
                    ...COUNTED_STATUSES,
                ]),
            )
            .select(
                trx.raw(
                    `COALESCE(SUM(grand_total) FILTER (WHERE status IN (${PAID_STATUSES.map(() => "?").join(",")})), 0) AS spent`,
                    [...PAID_STATUSES],
                ),
            )) as Array<{ customer_id: number | string; orders: string | number; spent: string | number }>;
        for (const row of rows) out.stats.set(Number(row.customer_id), { orders: Number(row.orders), spent: Number(row.spent) });
    }
    if (fields.includes("tags")) {
        const rows = (await trx
            .from("customer_tag_pivot")
            .innerJoin("customer_tags", "customer_tags.id", "customer_tag_pivot.tag_id")
            .whereIn("customer_tag_pivot.customer_id", ids)
            .orderBy("customer_tags.name", "asc")
            .select("customer_tag_pivot.customer_id", "customer_tags.name")) as Array<{
            customer_id: number | string;
            name: string;
        }>;
        for (const row of rows) {
            const id = Number(row.customer_id);
            out.tags.set(id, [...(out.tags.get(id) ?? []), row.name]);
        }
    }
    return out;
}

/**
 * One keyset page: up to `limit` customers of `query` with an id above `cursor`, in id order, with
 * only `fields` projected (plus the id the cursor needs).
 */
export async function exportPage(
    trx: TransactionClientContract,
    query: CustomerExportQuery,
    fields: readonly ExportField[],
    cursor: number,
    limit: number,
): Promise<ExportRow[]> {
    if (limit <= 0) return [];
    const base = (await matching(trx, query)
        .where("customers.id", ">", cursor)
        .orderBy("customers.id", "asc")
        .limit(limit)
        .select("customers.id", "customers.first_name", "customers.last_name", "customers.phone")) as Array<{
        id: number | string;
        first_name: string;
        last_name: string;
        phone: string | null;
    }>;
    const ids = base.map((row) => Number(row.id));
    const more = await extras(trx, ids, fields);
    return base.map((row) => {
        const id = Number(row.id);
        const out: ExportRow = { id };
        for (const field of fields) {
            if (field === "name") out.name = `${row.first_name} ${row.last_name}`.trim();
            else if (field === "phone") out.phone = row.phone;
            else if (field === "email") out.email = more.email.get(id) ?? null;
            else if (field === "address") out.address = more.address.get(id)?.address ?? null;
            else if (field === "city") out.city = more.address.get(id)?.city ?? null;
            else if (field === "orders_count") out.orders_count = more.stats.get(id)?.orders ?? 0;
            else if (field === "total_spent") out.total_spent = more.stats.get(id)?.spent ?? 0;
            else out.tags = more.tags.get(id) ?? [];
        }
        return out;
    });
}
