import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { toGregorian, toJalaali } from "@mohammadxali/jalaali-js";
import { DateTime } from "luxon";
import { createHash } from "node:crypto";

import { defaultLowStockThreshold, lowStockRowSql } from "#services/catalog/stock_availability";
import { computeSalesWindow, computeTopCategories, type SalesTotals } from "#services/reports/analytics_service";
import { periodBounds, REPORT_TZ, toReportPeriod } from "#services/reports/report_period";
import { runWithTenant } from "#services/tenant_context";

/**
 * The computed expectations of the MCP evals (`docs/mcp.md` §8.1: "expected answers are computed
 * checks"). The runner sends a batch of descriptors; each is evaluated against the seeded shop at
 * check time, read-only (the transaction is always rolled back), so "last 30 days" is right on any
 * day. Report numbers reuse the dashboard's own services, so an expectation and the tool that answers
 * it read the same definition. Presets mirror the MCP server's (`apps/mcp` conventions: Tehran days,
 * Jalali months and years, weeks from Saturday).
 */

export const PRESETS = [
    "today",
    "yesterday",
    "this_week",
    "last_7_days",
    "last_30_days",
    "this_month",
    "last_month",
    "this_year",
    "last_year",
] as const;
export type Preset = (typeof PRESETS)[number];

/** A window: a preset, or shop days `YYYY-MM-DD` (both included). */
export type PeriodSpec = Preset | { from: string; to: string };

export interface DayRange {
    from: string;
    to: string;
}

/** One expectation descriptor, as the runner sends it. */
export interface ExpectationSpec {
    id: string;
    kind: string;
    params?: Record<string, unknown>;
}

export interface ExpectationResult {
    id: string;
    ok: boolean;
    value?: unknown;
    error?: string;
}

function addDays(day: string, n: number): string {
    return DateTime.fromISO(day, { zone: "utc" }).plus({ days: n }).toISODate()!;
}

function jalaliMonthStart(day: string): string {
    const d = DateTime.fromISO(day, { zone: "utc" });
    const j = toJalaali(d.year, d.month, d.day);
    const g = toGregorian(j.jy, j.jm, 1);
    return DateTime.utc(g.gy, g.gm, g.gd).toISODate()!;
}

function jalaliYearStart(jy: number): string {
    const g = toGregorian(jy, 1, 1);
    return DateTime.utc(g.gy, g.gm, g.gd).toISODate()!;
}

/** A preset as shop days, the same way the MCP server resolves it. */
export function resolvePreset(preset: Preset, now: DateTime = DateTime.now()): DayRange {
    const today = now.setZone(REPORT_TZ).toISODate()!;
    switch (preset) {
        case "today":
            return { from: today, to: today };
        case "yesterday":
            return { from: addDays(today, -1), to: addDays(today, -1) };
        case "this_week": {
            /** Luxon weekday: Monday 1 … Sunday 7; Saturday is 6. Days since the last Saturday. */
            const weekday = DateTime.fromISO(today, { zone: "utc" }).weekday;
            return { from: addDays(today, -((weekday + 1) % 7)), to: today };
        }
        case "last_7_days":
            return { from: addDays(today, -6), to: today };
        case "last_30_days":
            return { from: addDays(today, -29), to: today };
        case "this_month":
            return { from: jalaliMonthStart(today), to: today };
        case "last_month": {
            const end = addDays(jalaliMonthStart(today), -1);
            return { from: jalaliMonthStart(end), to: end };
        }
        case "this_year": {
            const d = DateTime.fromISO(today, { zone: "utc" });
            return { from: jalaliYearStart(toJalaali(d.year, d.month, d.day).jy), to: today };
        }
        case "last_year": {
            const d = DateTime.fromISO(today, { zone: "utc" });
            const jy = toJalaali(d.year, d.month, d.day).jy;
            return { from: jalaliYearStart(jy - 1), to: addDays(jalaliYearStart(jy), -1) };
        }
    }
}

function rangeOf(period: unknown): DayRange {
    if (typeof period === "string") {
        if (!(PRESETS as readonly string[]).includes(period)) throw new Error(`unknown preset "${period}"`);
        return resolvePreset(period as Preset);
    }
    const p = period as { from?: unknown; to?: unknown } | undefined;
    if (typeof p?.from !== "string" || typeof p.to !== "string") throw new Error("period must be a preset or { from, to }");
    return { from: p.from, to: p.to };
}

/** Persian / Arabic digits → ASCII, then the last ten digits of a mobile (`9xxxxxxxxx`). */
function mobileKey(raw: string): string {
    const ascii = raw
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    return ascii.replace(/\D/g, "").slice(-10);
}

/** ي → ی, ك → ک, ZWNJ dropped, spaces collapsed: names compare across spelling variants. */
export function foldName(raw: string): string {
    return raw.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/‌/g, " ").replace(/\s+/g, " ").trim();
}

const SQL_FOLD = (column: string) => `regexp_replace(translate(${column}, 'يك' || chr(8204), 'یک '), '\\s+', ' ', 'g')`;

const MOBILE_SQL = (column: string) =>
    `right(regexp_replace(translate(coalesce(${column}, ''), '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '\\D', '', 'g'), 10)`;

type Params = Record<string, unknown>;

const str = (params: Params, key: string): string | undefined =>
    typeof params[key] === "string" ? (params[key] as string) : undefined;
const strs = (params: Params, key: string): string[] | undefined =>
    Array.isArray(params[key]) ? (params[key] as unknown[]).map(String) : undefined;
const num = (params: Params, key: string): number | undefined =>
    typeof params[key] === "number" ? (params[key] as number) : undefined;

class Evaluator {
    constructor(
        private readonly trx: TransactionClientContract,
        private readonly tenantId: number,
    ) {}

    async run(spec: ExpectationSpec): Promise<unknown> {
        const params = spec.params ?? {};
        switch (spec.kind) {
            case "shop":
                return this.shop(params);
            case "member":
                return this.member(params);
            case "orders":
                return this.orders(params);
            case "products":
                return this.products(params);
            case "sales":
                return this.sales(params);
            case "topProducts":
                return this.topProducts(params);
            case "topCategories":
                return this.topCategories(params);
            case "customers":
                return this.customers(params);
            case "coupons":
                return this.coupons(params);
            case "salesInvoices":
                return this.salesInvoices(params);
            case "feedback":
                return this.feedback(params);
            case "category":
                return this.category(params);
            case "tokens":
                return this.tokens(params);
            default:
                throw new Error(`unknown expectation kind "${spec.kind}"`);
        }
    }

    private async shop(params: Params) {
        const row = (await this.trx.from("tenants").where("id", this.tenantId).select("name", "slug").first()) as {
            name: string;
            slug: string;
        };
        return str(params, "select") === "slug" ? row.slug : row.name;
    }

    private async member(params: Params) {
        const role = str(params, "role") ?? "owner";
        const row = (await this.trx
            .from("users as u")
            .join("accounts as a", "a.id", "u.account_id")
            .where("u.tenant_id", this.tenantId)
            .where("u.role", role)
            .whereNull("u.deleted_at")
            .select(db.raw("coalesce(u.display_name, a.display_name) as name"))
            .first()) as { name: string } | null;
        if (!row) throw new Error(`no ${role} member`);
        return row.name;
    }

    private async orders(params: Params) {
        const query = this.trx.from("orders as o").where("o.tenant_id", this.tenantId).whereNull("o.deleted_at");
        const statuses = strs(params, "status");
        if (statuses) query.whereIn("o.status", statuses);
        if (params.paid === true) query.whereNotNull("o.date_paid_at");
        if (params.paid === false) query.whereNull("o.date_paid_at");
        const number = num(params, "number");
        if (number !== undefined) query.where("o.order_number", number);
        if (params.period !== undefined) {
            const { start, end } = periodBounds(rangeOf(params.period));
            query.where("o.created_at", ">=", start).where("o.created_at", "<", end);
        }
        const province = str(params, "province");
        if (province) {
            query.whereExists((sub) =>
                sub
                    .from("order_addresses as oa")
                    .join("regions as r", "r.id", "oa.region_id")
                    .whereRaw("oa.order_id = o.id")
                    .where("oa.kind", "shipping")
                    .where("r.code", province),
            );
        }
        const phone = str(params, "customerPhone");
        if (phone) {
            query.whereExists((sub) =>
                sub
                    .from("customers as c")
                    .whereRaw("c.id = o.customer_id")
                    .whereRaw(`${MOBILE_SQL("c.phone")} = ?`, [mobileKey(phone)]),
            );
        }
        const totalMin = num(params, "totalMinRial");
        if (totalMin !== undefined) query.where("o.grand_total", ">=", totalMin);
        const totalMax = num(params, "totalMaxRial");
        if (totalMax !== undefined) query.where("o.grand_total", "<=", totalMax);
        const select = str(params, "select") ?? "numbers";
        if (select === "count") {
            const row = (await query.count("* as n").first()) as { n: string | number };
            return Number(row.n);
        }
        if (select === "statusCounts") {
            const rows = (await query.groupBy("o.status").select("o.status").count("* as n")) as Array<{
                status: string;
                n: string | number;
            }>;
            return Object.fromEntries(rows.map((row) => [row.status, Number(row.n)]));
        }
        if (select === "topProvinceName") {
            const row = (await query
                .join("order_addresses as oa", (join) => join.on("oa.order_id", "o.id").andOnVal("oa.kind", "shipping"))
                .join("region_translations as rt", (join) => join.on("rt.region_id", "oa.region_id").andOnVal("rt.locale", "fa"))
                .groupBy("rt.name")
                .select("rt.name")
                .count("* as n")
                .orderBy("n", "desc")
                .first()) as { name: string } | null;
            if (!row) throw new Error("no orders with a shipping province");
            return row.name;
        }
        /** `top`: the first N by `sort` (`created_desc` default, or `total_desc`), never an error for more matches. */
        const top = num(params, "top");
        const limit = top ?? num(params, "limit") ?? 50;
        if (str(params, "sort") === "total_desc") query.orderBy("o.grand_total", "desc");
        query.orderBy("o.created_at", "desc");
        const rows = (await query.limit(limit + 1).select("o.order_number", "o.status", "o.grand_total")) as Array<{
            order_number: number | string;
            status: string;
            grand_total: number | string;
        }>;
        if (top !== undefined) rows.splice(top);
        else if (rows.length > limit) throw new Error(`more than ${limit} orders match; narrow the expectation`);
        if (select === "statuses") return rows.map((row) => row.status);
        if (select === "totals") return rows.map((row) => Number(row.grand_total));
        return rows.map((row) => String(row.order_number));
    }

    private async products(params: Params) {
        const query = this.trx
            .from("products as p")
            .join("product_translations as t", (join) => join.on("t.product_id", "p.id").andOnVal("t.locale", "fa"))
            .where("p.tenant_id", this.tenantId)
            .whereNull("p.deleted_at");
        const sku = str(params, "sku");
        if (sku) query.where("p.sku", sku);
        const statuses = strs(params, "status");
        if (statuses) query.whereIn("p.status", statuses);
        const stockStatus = str(params, "stockStatus");
        if (stockStatus) query.where("p.stock_status", stockStatus);
        if (params.lowStock === true) {
            const threshold = await defaultLowStockThreshold();
            query.whereExists((sub) =>
                sub.from("inventory_items as i").whereRaw("i.product_id = p.id").whereRaw(lowStockRowSql("i"), [threshold]),
            );
        }
        const category = str(params, "category");
        if (category) {
            query.whereExists((sub) =>
                sub
                    .from("product_category_links as l")
                    .join("product_category_translations as ct", "ct.category_id", "l.category_id")
                    .whereRaw("l.product_id = p.id")
                    .where("ct.locale", "fa")
                    .where("ct.name", category),
            );
        }
        const brand = str(params, "brand");
        if (brand) {
            query.whereExists((sub) =>
                sub
                    .from("product_brand_links as l")
                    .join("product_brand_translations as bt", "bt.brand_id", "l.brand_id")
                    .whereRaw("l.product_id = p.id")
                    .where("bt.locale", "fa")
                    .where("bt.name", brand),
            );
        }
        const priceMax = num(params, "priceMaxRial");
        if (priceMax !== undefined) query.where("p.regular_price", "<=", priceMax);
        const priceMin = num(params, "priceMinRial");
        if (priceMin !== undefined) query.where("p.regular_price", ">=", priceMin);
        const nameIncludes = str(params, "nameIncludes");
        if (nameIncludes) query.whereRaw(`${SQL_FOLD("t.name")} like ?`, [`%${foldName(nameIncludes)}%`]);

        const select = str(params, "select") ?? "names";
        if (select === "count") {
            const row = (await query.countDistinct("p.id as n").first()) as { n: string | number };
            return Number(row.n);
        }
        const limit = num(params, "limit") ?? 50;
        const rows = (await query
            .orderBy("p.id", "asc")
            .limit(limit + 1)
            .select(
                "p.id",
                "p.sku",
                "p.status",
                "p.regular_price",
                "p.sale_price",
                "p.current_price",
                "p.stock_status",
                "t.name",
                db.raw("(select sum(i.stock_quantity) from inventory_items i where i.product_id = p.id) as stock"),
            )) as Array<Record<string, unknown>>;
        if (rows.length > limit) throw new Error(`more than ${limit} products match; narrow the expectation`);
        const pick = (row: Record<string, unknown>): unknown => {
            switch (select) {
                case "skus":
                    return row.sku;
                case "price":
                    return Number(row.regular_price);
                case "salePrice":
                    return row.sale_price === null ? null : Number(row.sale_price);
                case "currentPrice":
                    return Number(row.current_price);
                case "stock":
                    return Number(row.stock);
                case "status":
                    return row.status;
                case "stockStatus":
                    return row.stock_status;
                case "ids":
                    return Number(row.id);
                default:
                    return row.name;
            }
        };
        return rows.map(pick);
    }

    private async sales(params: Params) {
        const range = rangeOf(params.period);
        const period = toReportPeriod(range.from, range.to);
        if (!period) throw new Error("invalid report period");
        const window = await computeSalesWindow(period, "day", "jalali");
        const metric = (str(params, "metric") ?? "total_sales") as keyof SalesTotals;
        if (!(metric in window.totals)) throw new Error(`unknown sales metric "${metric}"`);
        return window.totals[metric];
    }

    private leaderboardWindow(params: Params) {
        const range = rangeOf(params.period);
        const period = toReportPeriod(range.from, range.to);
        if (!period) throw new Error("invalid report period");
        const { start, end } = periodBounds(period);
        return { start, end, range: { start_date: period.from, end_date: period.to, days: period.days } };
    }

    /** The dashboard's top-products leaderboard (`AdminReportsController#computeTopProducts`). */
    private async topProducts(params: Params) {
        const { default: Controller } = await import("#controllers/admin/reports_controller");
        const compute = (
            Controller.prototype as unknown as {
                computeTopProducts: (
                    window: unknown,
                    limit: number,
                    locale: string,
                ) => Promise<{ data: Array<{ name: string; sku: string | null }> }>;
            }
        ).computeTopProducts;
        const result = await compute.call(null, this.leaderboardWindow(params), num(params, "limit") ?? 5, "fa");
        return result.data.map((row) => (str(params, "select") === "skus" ? row.sku : row.name));
    }

    private async topCategories(params: Params) {
        const result = await computeTopCategories(this.leaderboardWindow(params), num(params, "limit") ?? 5, "fa");
        return result.data.map((row) => row.name);
    }

    private async category(params: Params) {
        const name = str(params, "name");
        if (!name) throw new Error("category needs a name");
        const row = (await this.trx
            .from("product_category_translations")
            .where("tenant_id", this.tenantId)
            .where("locale", "fa")
            .where("name", name)
            .select("category_id")
            .first()) as { category_id: number | string } | null;
        if (!row) throw new Error(`no category "${name}"`);
        return Number(row.category_id);
    }

    private async customers(params: Params) {
        const query = this.trx.from("customers as c").where("c.tenant_id", this.tenantId).whereNull("c.deleted_at");
        const phone = str(params, "phone");
        if (phone) query.whereRaw(`${MOBILE_SQL("c.phone")} = ?`, [mobileKey(phone)]);
        const name = str(params, "name");
        if (name) query.whereRaw(`${SQL_FOLD("c.first_name || ' ' || c.last_name")} = ?`, [foldName(name)]);
        const select = str(params, "select") ?? "names";
        if (select === "count") {
            const row = (await query.count("* as n").first()) as { n: string | number };
            return Number(row.n);
        }
        const rows = (await query
            .orderBy("c.id")
            .limit(51)
            .select(
                "c.id",
                "c.first_name",
                "c.last_name",
                "c.phone",
                db.raw("(select count(*) from orders o where o.customer_id = c.id and o.deleted_at is null) as order_count"),
            )) as Array<Record<string, unknown>>;
        if (rows.length > 50) throw new Error("more than 50 customers match; narrow the expectation");
        if (select === "orderCount") return rows.map((row) => Number(row.order_count));
        if (select === "phones") return rows.map((row) => row.phone);
        if (select === "ids") return rows.map((row) => Number(row.id));
        return rows.map((row) => `${row.first_name} ${row.last_name}`);
    }

    private async coupons(params: Params) {
        const query = this.trx.from("coupons").where("tenant_id", this.tenantId).whereNull("deleted_at");
        const code = str(params, "code");
        if (code) query.whereRaw("upper(code) = upper(?)", [code]);
        const now = new Date();
        if (params.live === true) {
            query
                .where("status", "active")
                .where((q) => q.whereNull("starts_at").orWhere("starts_at", "<=", now))
                .where((q) => q.whereNull("expires_at").orWhere("expires_at", ">", now));
        }
        const within = num(params, "expiringWithinDays");
        if (within !== undefined) {
            query
                .where("status", "active")
                .where("expires_at", ">", now)
                .where("expires_at", "<=", DateTime.now().plus({ days: within }).toJSDate());
        }
        const rows = (await query.orderBy("code").select("code", "amount_percent", "amount_minor", "expires_at")) as Array<
            Record<string, unknown>
        >;
        const select = str(params, "select") ?? "codes";
        if (select === "count") return rows.length;
        if (select === "percent") return rows.map((row) => (row.amount_percent === null ? null : Number(row.amount_percent)));
        return rows.map((row) => row.code);
    }

    /** Sales invoices by derived state (`expired` is a sent one past its window), buyer phone and origin. */
    private async salesInvoices(params: Params) {
        const stateSql = "case when i.status = 'open' and i.expires_at <= now() then 'expired' else i.status end";
        const query = this.trx.from("sales_invoices as i").where("i.tenant_id", this.tenantId);
        const state = str(params, "state");
        if (state) query.whereRaw(`${stateSql} = ?`, [state]);
        const phone = str(params, "phone");
        if (phone) query.whereRaw(`${MOBILE_SQL("i.buyer->>'phone'")} = ?`, [mobileKey(phone)]);
        const createdVia = str(params, "createdVia");
        if (createdVia) query.where("i.created_via", createdVia);
        const select = str(params, "select") ?? "totals";
        if (select === "rowNames") {
            const rows = (await query
                .join("sales_invoice_lines as l", (join) => join.on("l.invoice_id", "i.id").andOn("l.tenant_id", "i.tenant_id"))
                .orderBy("i.id")
                .orderBy("l.position")
                .select("l.name")) as Array<{ name: string }>;
            return rows.map((row) => row.name);
        }
        const rows = (await query.orderBy("i.id").select("i.subtotal", "i.grand_total", db.raw(`${stateSql} as state`))) as Array<
            Record<string, unknown>
        >;
        if (select === "states") return rows.map((row) => row.state);
        if (select === "subtotals") return rows.map((row) => Number(row.subtotal));
        return rows.map((row) => Number(row.grand_total));
    }

    /** `mcp_feedback` rows since an instant (the write-shop db check of `send_feedback`). */
    private async feedback(params: Params) {
        const query = this.trx.from("mcp_feedback").where("tenant_id", this.tenantId);
        const since = str(params, "since");
        if (since) query.where("created_at", ">=", new Date(since));
        const tool = str(params, "tool");
        if (tool) query.where("tool", tool);
        const sentiment = str(params, "sentiment");
        if (sentiment) query.where("sentiment", sentiment);
        const textIncludes = str(params, "textIncludes");
        if (textIncludes) query.where("text", "like", `%${textIncludes}%`);
        if (str(params, "select") === "texts")
            return ((await query.orderBy("id").select("text")) as Array<{ text: string }>).map((row) => row.text);
        const row = (await query.count("* as n").first()) as { n: string | number };
        return Number(row.n);
    }

    /** How many of the given raw tokens match a live personal grant of this shop (the dry run's token check). */
    private async tokens(params: Params) {
        const raw = strs(params, "tokens") ?? [];
        const hashes = raw.map((token) => createHash("sha256").update(token).digest("hex"));
        if (hashes.length === 0) return 0;
        const row = (await this.trx
            .from("mcp_personal_tokens as t")
            .join("oauth_grants as g", "g.id", "t.grant_id")
            .where("t.tenant_id", this.tenantId)
            .whereIn("t.token_hash", hashes)
            .whereNull("g.revoked_at")
            .where((q) => q.whereNull("t.expires_at").orWhere("t.expires_at", ">", new Date()))
            .count("* as n")
            .first()) as { n: string | number };
        return Number(row.n);
    }
}

/**
 * Evaluates a batch of expectations against the eval shop `slug`, then rolls the transaction back:
 * an expectation never writes. The batch runs under row-level security as the runtime role
 * (`raayti_app`), because the report services it reuses rely on RLS for their tenant scope (as they
 * do in production): on the default connection, switched to `raayti_app` for the transaction when
 * that connection's role bypasses RLS (the test suite's superuser).
 */
export async function evaluateExpectations(slug: string, specs: ExpectationSpec[]): Promise<ExpectationResult[]> {
    const tenant = (await db.connection("postgres_admin").from("tenants").where("slug", slug).select("id").first()) as {
        id: number | string;
    } | null;
    if (!tenant) return specs.map((spec) => ({ id: spec.id, ok: false, error: `no shop "${slug}"; run mcp:eval:seed` }));
    const tenantId = Number(tenant.id);
    const trx = await db.connection().transaction();
    try {
        const role = (await trx.rawQuery("select rolbypassrls from pg_roles where rolname = current_user")) as {
            rows: Array<{ rolbypassrls: boolean }>;
        };
        if (role.rows[0]?.rolbypassrls) await trx.rawQuery("set local role raayti_app");
        await trx.rawQuery("select set_config('app.current_tenant', ?, true)", [String(tenantId)]);
        const evaluator = new Evaluator(trx, tenantId);
        return await runWithTenant(BigInt(tenantId), trx, async () => {
            const results: ExpectationResult[] = [];
            for (const spec of specs) {
                await trx.rawQuery("savepoint expectation");
                try {
                    results.push({ id: spec.id, ok: true, value: await evaluator.run(spec) });
                    await trx.rawQuery("release savepoint expectation");
                } catch (error) {
                    await trx.rawQuery("rollback to savepoint expectation");
                    results.push({ id: spec.id, ok: false, error: error instanceof Error ? error.message : String(error) });
                }
            }
            return results;
        });
    } finally {
        await trx.rollback();
    }
}
