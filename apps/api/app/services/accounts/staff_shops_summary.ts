import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { can } from "#authz/capabilities";
import type { MemberRole } from "#authz/roles";
import { AccountDirectory } from "#services/accounts/account_directory";
import type { Impersonation } from "#services/auth/impersonation";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { resolveStorefrontUrl } from "#services/platform/storefront_url";
import { DASHBOARD_TZ, dashboardWindow, OVERDUE_HOURS } from "#services/reports/dashboard_service";
import { notSampleOrderSql } from "#services/samples/sample_kinds";
import { BRANDING_GROUP } from "#services/storefront_branding_service";
import env from "#start/env";

/** Days in the headline sales window (today included). */
export const SUMMARY_DAYS = 30;

const PAID_SQL = "('processing','completed','refunded')";
const NOT_PLACED_SQL = "('draft','failed')";

/**
 * A shop's headline numbers. A field is `null` when the member's role does not hold the capability
 * that reads it in that shop (`#authz/capabilities`): sales need `analytics.view`, the order queue
 * and returns `orders.manage`, reviews `catalog.manage`. Money is BASE minor units (Rial).
 */
export interface StaffShopMetrics {
    orders_today: number | null;
    orders_30d: number | null;
    revenue_today: number | null;
    revenue_30d: number | null;
    /** Paid revenue per shop day, oldest first, {@link SUMMARY_DAYS} long. */
    revenue_series: number[] | null;
    awaiting_shipment: number | null;
    overdue: number | null;
    pending_reviews: number | null;
    open_returns: number | null;
}

/** One shop of the account, as the shop list shows it. */
export interface StaffShopSummary {
    shop_id: number;
    slug: string;
    role: MemberRole;
    storefront_url: string;
    /** The host shoppers type (`storefront_url` without the scheme). */
    address: string;
    has_custom_domain: boolean;
    maintenance: boolean;
    plan: { key: string; name: string } | null;
    subscription: { status: string; trial_ends_at: string | null; current_period_end: string | null } | null;
    /** The last time anyone on the team used this shop's dashboard. */
    last_activity_at: string | null;
    /** The storefront's branding: its public name, tagline and accent colour pair (CSS colours). */
    brand: { name: string | null; tagline: string | null; accent: string | null; accent_foreground: string | null };
    /** The display currency money is shown in: its symbol and BASE-minor per major unit. */
    currency: { code: string; symbol: string; base_ratio: number };
    /** `null` for a suspended or archived shop (it answers 503; there is nothing to act on). */
    metrics: StaffShopMetrics | null;
}

export interface StaffShopsSummaryView {
    data: StaffShopSummary[];
    meta: { generated_at: string; timezone: string; days: number };
}

type Id = number;

/** One shop's numbers before the role filter. */
export interface RawMetrics {
    ordersToday: number;
    orders30d: number;
    revenueToday: number;
    revenue30d: number;
    series: number[];
    awaiting: number;
    overdue: number;
    pendingReviews: number;
    openReturns: number;
}

function admin() {
    return db.connection("postgres_admin");
}

const num = (value: unknown): number => Number(value ?? 0);

function iso(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** A Postgres array literal of tenant ids, bound as one value (`= ANY(CAST(:ids AS bigint[]))`). */
function idArray(ids: Id[]): string {
    return `{${ids.map((id) => String(Math.trunc(id))).join(",")}}`;
}

/**
 * The headline numbers of several shops in four statements on `postgres_admin`, every one filtered
 * by `tenant_id = ANY(…)` explicitly (this route has no tenant transaction). Definitions match the
 * dashboard (`dashboard_service.ts`): placed = not draft or failed, revenue = paid statuses,
 * staff-placed orders left out of sales but kept in the shipping queue; days are shop days.
 */
async function rawMetrics(tenantIds: Id[], now: DateTime): Promise<Map<Id, RawMetrics>> {
    const out = new Map<Id, RawMetrics>();
    if (tenantIds.length === 0) return out;
    const ids = idArray(tenantIds);
    const win = dashboardWindow(SUMMARY_DAYS, now);
    const days = Array.from({ length: SUMMARY_DAYS }, (_, i) => win.start.plus({ days: i }).toISODate()!);
    const todayIso = win.today.toISODate()!;
    for (const id of tenantIds) {
        out.set(id, {
            ordersToday: 0,
            orders30d: 0,
            revenueToday: 0,
            revenue30d: 0,
            series: days.map(() => 0),
            awaiting: 0,
            overdue: 0,
            pendingReviews: 0,
            openReturns: 0,
        });
    }

    const [daily, queue, reviews, returns] = await Promise.all([
        admin().rawQuery<{ rows: Array<{ tenant_id: unknown; day: string; placed: unknown; revenue: unknown }> }>(
            `SELECT tenant_id,
                    to_char((created_at AT TIME ZONE :tz)::date, 'YYYY-MM-DD') AS day,
                    COUNT(*) FILTER (WHERE status NOT IN ${NOT_PLACED_SQL}) AS placed,
                    COALESCE(SUM(grand_total) FILTER (WHERE status IN ${PAID_SQL}), 0) AS revenue
             FROM orders
             WHERE tenant_id = ANY(CAST(:ids AS bigint[])) AND deleted_at IS NULL AND NOT placed_by_staff AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()}
               AND created_at >= :from AND created_at < :to
             GROUP BY 1, 2`,
            { tz: DASHBOARD_TZ, ids, from: win.start.toJSDate(), to: win.endExclusive.toJSDate() },
        ),
        admin().rawQuery<{ rows: Array<{ tenant_id: unknown; awaiting: unknown; overdue: unknown }> }>(
            `SELECT tenant_id,
                    COUNT(*) AS awaiting,
                    COUNT(*) FILTER (WHERE COALESCE(date_paid_at, created_at) < now() - make_interval(hours => :hours)) AS overdue
             FROM orders
             WHERE tenant_id = ANY(CAST(:ids AS bigint[])) AND deleted_at IS NULL AND status = 'processing' AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()}
             GROUP BY 1`,
            { ids, hours: OVERDUE_HOURS },
        ),
        admin().rawQuery<{ rows: Array<{ tenant_id: unknown; n: unknown }> }>(
            `SELECT tenant_id, COUNT(*) AS n FROM product_reviews
             WHERE tenant_id = ANY(CAST(:ids AS bigint[])) AND status = 'pending'
             GROUP BY 1`,
            { ids },
        ),
        admin().rawQuery<{ rows: Array<{ tenant_id: unknown; n: unknown }> }>(
            `SELECT tenant_id, COUNT(*) AS n FROM return_requests
             WHERE tenant_id = ANY(CAST(:ids AS bigint[])) AND status = 'requested'
             GROUP BY 1`,
            { ids },
        ),
    ]);

    for (const row of daily.rows) {
        const entry = out.get(num(row.tenant_id));
        const index = days.indexOf(row.day);
        if (!entry || index === -1) continue;
        const placed = num(row.placed);
        const revenue = num(row.revenue);
        entry.series[index] = revenue;
        entry.orders30d += placed;
        entry.revenue30d += revenue;
        if (row.day === todayIso) {
            entry.ordersToday = placed;
            entry.revenueToday = revenue;
        }
    }
    for (const row of queue.rows) {
        const entry = out.get(num(row.tenant_id));
        if (!entry) continue;
        entry.awaiting = num(row.awaiting);
        entry.overdue = num(row.overdue);
    }
    for (const row of reviews.rows) {
        const entry = out.get(num(row.tenant_id));
        if (entry) entry.pendingReviews = num(row.n);
    }
    for (const row of returns.rows) {
        const entry = out.get(num(row.tenant_id));
        if (entry) entry.openReturns = num(row.n);
    }
    return out;
}

/** Blanks every number `role` may not read in that shop (the capability matrix decides). */
export function metricsForRole(role: MemberRole, raw: RawMetrics): StaffShopMetrics {
    const sales = can(role, "analytics.view");
    const orders = can(role, "orders.manage");
    const catalog = can(role, "catalog.manage");
    return {
        orders_today: orders ? raw.ordersToday : null,
        orders_30d: orders ? raw.orders30d : null,
        revenue_today: sales ? raw.revenueToday : null,
        revenue_30d: sales ? raw.revenue30d : null,
        revenue_series: sales ? raw.series : null,
        awaiting_shipment: orders ? raw.awaiting : null,
        overdue: orders ? raw.overdue : null,
        pending_reviews: catalog ? raw.pendingReviews : null,
        open_returns: orders ? raw.openReturns : null,
    };
}

/** A CSS colour the brand editor writes (hex or a colour function of plain numbers); anything else is dropped. */
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(oklch|oklab|lch|lab|rgb|rgba|hsl|hsla)\([0-9.,%\s/+-]+\))$/i;

const BRAND_KEYS = ["name", "tagline", "palette_accent", "palette_accent_foreground"] as const;

function text(value: unknown, max: number): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : null;
}

function color(value: unknown): string | null {
    return typeof value === "string" && SAFE_COLOR.test(value.trim()) ? value.trim() : null;
}

/** Each shop's branding settings, read on `postgres_admin` with an explicit tenant filter. */
async function brands(tenantIds: Id[], group: string): Promise<Map<Id, StaffShopSummary["brand"]>> {
    const out = new Map<Id, StaffShopSummary["brand"]>();
    if (tenantIds.length === 0) return out;
    const rows = (await admin()
        .from("settings")
        .whereIn("tenant_id", tenantIds.map(String))
        .where("group_key", group)
        .whereIn("key", [...BRAND_KEYS])
        .select("tenant_id", "key", "value")) as Array<{ tenant_id: unknown; key: string; value: unknown }>;
    for (const id of tenantIds) {
        const own = new Map(rows.filter((row) => num(row.tenant_id) === id).map((row) => [row.key, row.value]));
        out.set(id, {
            name: text(own.get("name"), 80),
            tagline: text(own.get("tagline"), 140),
            accent: color(own.get("palette_accent")),
            accent_foreground: color(own.get("palette_accent_foreground")),
        });
    }
    return out;
}

const DEFAULT_CURRENCY = { code: "IRT", symbol: "تومان", base_ratio: 10 };

/** Each shop's display currency: the General `currency_display_default` setting, else toman. */
async function displayCurrencies(tenantIds: Id[]): Promise<Map<Id, StaffShopSummary["currency"]>> {
    const out = new Map<Id, StaffShopSummary["currency"]>();
    if (tenantIds.length === 0) return out;
    const [settings, currencies] = await Promise.all([
        admin()
            .from("settings")
            .whereIn("tenant_id", tenantIds.map(String))
            .where("group_key", "general")
            .where("key", "currency_display_default")
            .select("tenant_id", "value") as Promise<Array<{ tenant_id: unknown; value: unknown }>>,
        admin().from("currencies").select("code", "symbol", "base_ratio") as Promise<
            Array<{ code: string; symbol: string; base_ratio: unknown }>
        >,
    ]);
    const byCode = new Map(currencies.map((row) => [row.code, row]));
    const chosen = new Map(settings.map((row) => [num(row.tenant_id), typeof row.value === "string" ? row.value : null]));
    for (const id of tenantIds) {
        const row = byCode.get(chosen.get(id) ?? "IRT") ?? byCode.get("IRT");
        out.set(id, row ? { code: row.code, symbol: row.symbol, base_ratio: num(row.base_ratio) || 1 } : DEFAULT_CURRENCY);
    }
    return out;
}

interface ShopRow {
    id: unknown;
    maintenance_mode: boolean;
    last_admin_activity_at: unknown;
    plan_key: string | null;
    plan_name: string | null;
    sub_status: string | null;
    trial_ends_at: unknown;
    current_period_end: unknown;
}

async function compute(accountId: number, now: DateTime): Promise<StaffShopsSummaryView> {
    const memberships = await AccountDirectory.memberships(accountId);
    const tenantIds = memberships.map((m) => m.shop.id);
    const live = memberships.filter((m) => m.shop.status === "active").map((m) => m.shop.id);
    if (tenantIds.length === 0) {
        return { data: [], meta: { generated_at: now.toUTC().toISO()!, timezone: DASHBOARD_TZ, days: SUMMARY_DAYS } };
    }

    const [shops, domains, currencies, metrics, branding] = await Promise.all([
        admin()
            .from("tenants as t")
            .leftJoin("plans as p", "p.id", "t.plan_id")
            .leftJoin("subscriptions as s", "s.tenant_id", "t.id")
            .whereIn("t.id", tenantIds.map(String))
            .select(
                "t.id",
                "t.maintenance_mode",
                "t.last_admin_activity_at",
                "p.key as plan_key",
                "p.name as plan_name",
                "s.status as sub_status",
                "s.trial_ends_at",
                "s.current_period_end",
            ) as Promise<ShopRow[]>,
        admin()
            .from("tenant_domains")
            .whereIn("tenant_id", tenantIds.map(String))
            .orderBy("id", "asc")
            .select("tenant_id", "domain", "kind", "is_primary", "tls_status") as Promise<
            Array<{ tenant_id: unknown; domain: string; kind: string; is_primary: boolean; tls_status: string }>
        >,
        displayCurrencies(tenantIds),
        rawMetrics(live, now),
        brands(tenantIds, BRANDING_GROUP),
    ]);

    const byId = new Map(shops.map((row) => [num(row.id), row]));
    const template = env.get("SHOP_URL_TEMPLATE");
    const data = memberships.map((membership): StaffShopSummary => {
        const id = membership.shop.id;
        const row = byId.get(id);
        const own = domains
            .filter((d) => num(d.tenant_id) === id)
            .map((d) => ({
                domain: String(d.domain),
                kind: String(d.kind),
                isPrimary: Boolean(d.is_primary),
                tlsStatus: String(d.tls_status),
            }));
        const storefront = resolveStorefrontUrl({ slug: membership.shop.slug, domains: own, template });
        const raw = metrics.get(id);
        return {
            shop_id: id,
            slug: membership.shop.slug,
            role: membership.role,
            storefront_url: storefront,
            address: storefront.replace(/^https?:\/\//, ""),
            has_custom_domain: own.some((d) => d.kind === "custom" && d.tlsStatus === "active"),
            maintenance: Boolean(row?.maintenance_mode),
            plan: row?.plan_key && row.plan_name ? { key: row.plan_key, name: row.plan_name } : null,
            subscription: row?.sub_status
                ? {
                      status: row.sub_status,
                      trial_ends_at: iso(row.trial_ends_at),
                      current_period_end: iso(row.current_period_end),
                  }
                : null,
            last_activity_at: iso(row?.last_admin_activity_at),
            brand: branding.get(id) ?? { name: null, tagline: null, accent: null, accent_foreground: null },
            currency: currencies.get(id) ?? DEFAULT_CURRENCY,
            metrics: raw ? metricsForRole(membership.role, raw) : null,
        };
    });
    return { data, meta: { generated_at: now.toUTC().toISO()!, timezone: DASHBOARD_TZ, days: SUMMARY_DAYS } };
}

/**
 * `GET /api/v1/staff/shops/summary`: per membership, the shop's address, status, plan and headline
 * numbers for the shop list. Cached a minute per account under `account:<id>` (membership writes
 * bust it) and the tenant registry tag (renames, status changes); the numbers may lag a minute,
 * which a list of shops can afford. Under a console impersonation token the answer is narrowed after
 * the cache read to the pinned shop, like `GET /staff/me`.
 */
export async function staffShopsSummary(accountId: number, impersonation: Impersonation | null): Promise<StaffShopsSummaryView> {
    const cached = await cache.getOrSet({
        key: CacheKeys.staff.shopsSummary(accountId),
        ttl: "60s",
        grace: false,
        tags: [CacheTags.staffAccount(accountId), CacheTags.tenants],
        factory: () => compute(accountId, DateTime.now()),
    });
    if (!impersonation) return cached;
    return { ...cached, data: cached.data.filter((shop) => shop.shop_id === impersonation.tenantId) };
}
