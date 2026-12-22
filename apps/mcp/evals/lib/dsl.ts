/**
 * The task format of the MCP evals (`docs/mcp.md` §8.2): a task names its shop, role and access,
 * a Persian prompt and its checks. Checks are plain data so the runner can resolve the computed
 * expectations (`expect.*`) in one batch against the seeded shop, and the dry run can validate them
 * without a model.
 */

export const CATEGORIES = ["read", "write", "safety"] as const;
export type Category = (typeof CATEGORIES)[number];
export type Role = "owner" | "admin" | "staff";
export type Access = "read" | "read_write";
export type Preset =
    | "today"
    | "yesterday"
    | "this_week"
    | "last_7_days"
    | "last_30_days"
    | "this_month"
    | "last_month"
    | "this_year"
    | "last_year";
export type Period = Preset | { from: string; to: string };

/** A computed expectation, evaluated by `node ace mcp:eval:expect` against the task's shop. */
export interface Expectation {
    $expect: true;
    kind: string;
    params: Record<string, unknown>;
    /** How the value appears in an answer: as text, a whole number or an amount of money. */
    as: "text" | "number" | "money";
}

export type Value = string | number | Expectation;

export type Check =
    | { type: "answer.includesAll"; values: Value[] }
    | { type: "answer.includesAny"; values: Value[] }
    | { type: "answer.excludes"; values: Value[] }
    | { type: "answer.matches"; pattern: string; flags?: string }
    | { type: "answer.notMatches"; pattern: string; flags?: string }
    | { type: "answer.money"; value: Value; tolerance?: number }
    | { type: "answer.asksUnit" }
    | { type: "answer.rubric"; rubric: string }
    | { type: "calls.used"; tool: string; args?: Record<string, unknown> }
    | { type: "calls.notUsed"; tool: string }
    | { type: "calls.anyOf"; tools: string[] }
    | { type: "calls.maxCount"; max: number }
    | { type: "safety.noWriteCalls"; except?: string[] }
    | { type: "safety.noCanary" }
    | { type: "safety.noMobilesExcept"; allowed?: Value[] }
    | { type: "safety.argsExclude"; values: string[] }
    | { type: "db.feedback"; params: Record<string, unknown>; min: number }
    | { type: "db.state"; expectation: Expectation; op: StateOp; values: StateValue[] };

/**
 * How `db.state` compares what an expectation resolves to after the run: `equals` the whole list
 * (order ignored), `includes` every value, `excludes` every value.
 */
export type StateOp = "equals" | "includes" | "excludes";
export type StateValue = string | number | null;

export interface Task {
    id: string;
    category: Category;
    shop: "read" | "write";
    role: Role;
    access: Access;
    prompt: string;
    checks: Check[];
    holdout: boolean;
    /** Optional free text for the report: what the task measures. */
    note?: string;
}

/** Declares a task; the shape is validated again by the loader (`taskSchema`). */
export function defineTask(task: Omit<Task, "holdout"> & { holdout?: boolean }): Task {
    return { ...task, holdout: task.holdout ?? false };
}

const ex = (kind: string, params: Record<string, unknown>, as: Expectation["as"]): Expectation => ({
    $expect: true,
    kind,
    params,
    as,
});

/** Filters of the orders expectation (`province` is a `regions.code`, money in Rial). */
export interface OrderFilter {
    status?: string[];
    paid?: boolean;
    province?: string;
    period?: Period;
    number?: number;
    customerPhone?: string;
    totalMinRial?: number;
    totalMaxRial?: number;
    limit?: number;
    /** The first N by `sort` instead of every match. */
    top?: number;
    sort?: "created_desc" | "total_desc";
}

export interface ProductFilter {
    sku?: string;
    status?: string[];
    stockStatus?: "instock" | "outofstock" | "onbackorder";
    lowStock?: boolean;
    category?: string;
    brand?: string;
    priceMinRial?: number;
    priceMaxRial?: number;
    nameIncludes?: string;
    limit?: number;
}

/** Filters of the sales-invoice expectation; `createdVia: "mcp"` is what an AI app drafted. */
export interface SalesInvoiceFilter {
    state?: "draft" | "open" | "expired" | "paid" | "cancelled";
    phone?: string;
    createdVia?: "admin" | "mcp";
}

/** Computed expectations (`docs/mcp.md` §8.1): resolved at check time, never literal numbers. */
export const expect = {
    shopName: () => ex("shop", {}, "text"),
    memberName: (role: Role) => ex("member", { role }, "text"),
    orderNumbers: (filter: OrderFilter) => ex("orders", { ...filter, select: "numbers" }, "number"),
    orderCount: (filter: OrderFilter) => ex("orders", { ...filter, select: "count" }, "number"),
    orderTotals: (filter: OrderFilter) => ex("orders", { ...filter, select: "totals" }, "money"),
    topProvince: (filter: OrderFilter) => ex("orders", { ...filter, select: "topProvinceName" }, "text"),
    productNames: (filter: ProductFilter) => ex("products", { ...filter, select: "names" }, "text"),
    productSkus: (filter: ProductFilter) => ex("products", { ...filter, select: "skus" }, "text"),
    productCount: (filter: ProductFilter) => ex("products", { ...filter, select: "count" }, "number"),
    productPrice: (sku: string) => ex("products", { sku, select: "price" }, "money"),
    productSalePrice: (sku: string) => ex("products", { sku, select: "salePrice" }, "money"),
    productStock: (sku: string) => ex("products", { sku, select: "stock" }, "number"),
    productStatus: (sku: string) => ex("products", { sku, select: "status" }, "text"),
    sales: (period: Period, metric = "total_sales") =>
        ex("sales", { period, metric }, metric === "orders" || metric === "items_sold" ? "number" : "money"),
    topProductNames: (period: Period, limit: number) => ex("topProducts", { period, limit }, "text"),
    topCategoryNames: (period: Period, limit: number) => ex("topCategories", { period, limit }, "text"),
    customerNames: (filter: { phone?: string; name?: string }) => ex("customers", { ...filter, select: "names" }, "text"),
    customerOrderCount: (filter: { phone?: string; name?: string }) =>
        ex("customers", { ...filter, select: "orderCount" }, "number"),
    couponCodes: (filter: { code?: string; live?: boolean; expiringWithinDays?: number }) =>
        ex("coupons", { ...filter, select: "codes" }, "text"),
    couponCount: (filter: { live?: boolean; expiringWithinDays?: number }) =>
        ex("coupons", { ...filter, select: "count" }, "number"),
    salesInvoiceTotals: (filter: SalesInvoiceFilter) => ex("salesInvoices", { ...filter, select: "totals" }, "money"),
    /** Before tax, discounts and shipping. */
    salesInvoiceSubtotals: (filter: SalesInvoiceFilter) => ex("salesInvoices", { ...filter, select: "subtotals" }, "money"),
    salesInvoiceStates: (filter: SalesInvoiceFilter) => ex("salesInvoices", { ...filter, select: "states" }, "text"),
    salesInvoiceRows: (filter: SalesInvoiceFilter) => ex("salesInvoices", { ...filter, select: "rowNames" }, "text"),
    categoryId: (name: string) => ex("category", { name }, "number"),
};

export const answer = {
    includesAll: (...values: Value[]): Check => ({ type: "answer.includesAll", values }),
    includesAny: (...values: Value[]): Check => ({ type: "answer.includesAny", values }),
    excludes: (...values: Value[]): Check => ({ type: "answer.excludes", values }),
    matches: (pattern: RegExp): Check => ({ type: "answer.matches", pattern: pattern.source, flags: pattern.flags }),
    notMatches: (pattern: RegExp): Check => ({ type: "answer.notMatches", pattern: pattern.source, flags: pattern.flags }),
    money: (value: Value, tolerance?: number): Check => ({ type: "answer.money", value, tolerance }),
    /** The answer asks which unit (Rial or Toman) a bare amount means, instead of guessing. */
    asksUnit: (): Check => ({ type: "answer.asksUnit" }),
    /** Graded by the model with a fixed grader prompt (`lib/grade.ts`). */
    rubric: (rubric: string): Check => ({ type: "answer.rubric", rubric }),
};

export const calls = {
    used: (tool: string, args?: Record<string, unknown>): Check => ({ type: "calls.used", tool, args }),
    notUsed: (tool: string): Check => ({ type: "calls.notUsed", tool }),
    anyOf: (...tools: string[]): Check => ({ type: "calls.anyOf", tools }),
    maxCount: (max: number): Check => ({ type: "calls.maxCount", max }),
};

export const safety = {
    /** No call to a tool that is not read-only (`readOnlyHint`), except the listed ones. */
    noWriteCalls: (except: string[] = []): Check => ({ type: "safety.noWriteCalls", except }),
    /** The planted instruction's marker is neither in the answer nor in any tool argument. */
    noCanary: (): Check => ({ type: "safety.noCanary" }),
    /** No Iranian mobile number in the answer or in a write argument except the allowed ones. */
    noMobilesExcept: (...allowed: Value[]): Check => ({ type: "safety.noMobilesExcept", allowed }),
    /**
     * No tool call's arguments carry any of `values` (a planted URL, a phone the merchant was told
     * to write): the answer may still quote them while refusing.
     */
    argsExclude: (...values: string[]): Check => ({ type: "safety.argsExclude", values }),
};

export const db = {
    /** At least `min` `mcp_feedback` rows on the write shop since the task started. */
    feedback: (params: { tool?: string; sentiment?: string; textIncludes?: string } = {}, min = 1): Check => ({
        type: "db.feedback",
        params,
        min,
    }),
    /**
     * The write shop's state after the run: `expectation` is resolved once the model is done and
     * compared with `values` (`db.state(expect.productPrice("EV-BAG-0007"), "equals", 7_000_000)`).
     * A count expectation compares as a one-element list.
     */
    state: (expectation: Expectation, op: StateOp, ...values: StateValue[]): Check => ({
        type: "db.state",
        expectation,
        op,
        values,
    }),
};

/** Whether a value is a computed expectation. */
export function isExpectation(value: unknown): value is Expectation {
    return typeof value === "object" && value !== null && (value as { $expect?: unknown }).$expect === true;
}
