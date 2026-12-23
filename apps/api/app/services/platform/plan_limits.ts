import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { notSampleOrderSql, notSampleRecordSql } from "#services/samples/sample_kinds";

/** Months are Tehran months, as in the console's usage numbers. */
const OPS_TZ = "Asia/Tehran";

/** What a plan can cap, by its key in `plans.limits`. */
const LIMITS = {
    products: "max_products",
    storage: "max_storage_bytes",
    orders: "max_orders_per_month",
} as const;

export type PlanResource = keyof typeof LIMITS;

export interface ShopPlan {
    key: string | null;
    name: string | null;
    limits: Record<PlanResource, number | null>;
}

export interface UsageMeter {
    used: number;
    /** `null` means the plan sets no cap. */
    limit: number | null;
}

function admin() {
    return db.connection("postgres_admin");
}

/** The first moment of the current month, and of the next one, when the order count starts over. */
function month(now = DateTime.now()) {
    const start = now.setZone(OPS_TZ).startOf("month");
    return { start, next: start.plus({ months: 1 }) };
}

/** The shop's plan and its caps; a missing or malformed cap is no cap. */
export async function planOf(tenantId: number): Promise<ShopPlan> {
    const row = await admin()
        .from("tenants as t")
        .leftJoin("plans as p", "p.id", "t.plan_id")
        .where("t.id", tenantId)
        .select("p.key", "p.name", "p.limits")
        .first();
    const caps = (row?.limits ?? {}) as Record<string, unknown>;
    const cap = (resource: PlanResource) => {
        const value = caps[LIMITS[resource]];
        return typeof value === "number" && value >= 0 ? value : null;
    };
    return {
        key: row?.key ?? null,
        name: row?.name ?? null,
        limits: { products: cap("products"), storage: cap("storage"), orders: cap("orders") },
    };
}

/**
 * What the shop uses of one resource now, counted the way the console counts it: trashed products and
 * sample data are free. Reads on the admin connection with the shop as an explicit filter.
 */
async function used(tenantId: number, resource: PlanResource): Promise<number> {
    const sql: Record<PlanResource, string> = {
        products: `SELECT COUNT(*)::bigint AS n FROM products WHERE tenant_id = :id AND deleted_at IS NULL AND ${notSampleRecordSql("product", "products")}`,
        storage: `SELECT COALESCE(SUM(size_bytes), 0)::bigint AS n FROM media WHERE tenant_id = :id AND ${notSampleRecordSql("media", "media")}`,
        orders: `SELECT COUNT(*)::bigint AS n FROM orders WHERE tenant_id = :id AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND created_at >= :from`,
    };
    const bindings: Record<string, string | number> =
        resource === "orders" ? { id: tenantId, from: month().start.toUTC().toISO()! } : { id: tenantId };
    const result = await admin().rawQuery(sql[resource], bindings);
    return Number(result.rows[0].n);
}

/** The plan with every meter, for the dashboard's «Plan and usage» page. */
export async function shopUsage(tenantId: number) {
    const [plan, products, storage, orders] = await Promise.all([
        planOf(tenantId),
        used(tenantId, "products"),
        used(tenantId, "storage"),
        used(tenantId, "orders"),
    ]);
    const meter = (resource: PlanResource, value: number): UsageMeter => ({ used: value, limit: plan.limits[resource] });
    return {
        plan_name: plan.name,
        products: meter("products", products),
        storage_bytes: meter("storage", storage),
        orders_this_month: meter("orders", orders),
        orders_reset_on: month().next.toISODate()!,
    };
}

/** How many more products the plan allows; `Infinity` without a cap. */
export async function productRoom(tenantId: number): Promise<number> {
    const { limits } = await planOf(tenantId);
    if (limits.products === null) return Number.POSITIVE_INFINITY;
    return Math.max(0, limits.products - (await used(tenantId, "products")));
}

/**
 * Refuses products past the plan's cap with 403 `E_PLAN_PRODUCTS`. A shop already above it (a smaller
 * plan, a lowered cap) keeps selling and editing everything it has; only adding stops.
 */
export async function assertProductRoom(tenantId: number, adding = 1): Promise<void> {
    if (adding <= 0 || (await productRoom(tenantId)) >= adding) return;
    const { limits } = await planOf(tenantId);
    throw new PlatformError(403, "E_PLAN_PRODUCTS", "The plan's product limit is reached", { limit: limits.products });
}

/**
 * Refuses a new file once the plan's storage is full, with 403 `E_PLAN_STORAGE`. The last file may run
 * slightly over: its stored size is only known after it is compressed.
 */
export async function assertStorageRoom(tenantId: number): Promise<void> {
    const { limits } = await planOf(tenantId);
    if (limits.storage === null || (await used(tenantId, "storage")) < limits.storage) return;
    throw new PlatformError(403, "E_PLAN_STORAGE", "The plan's storage is full", { limit: limits.storage });
}
