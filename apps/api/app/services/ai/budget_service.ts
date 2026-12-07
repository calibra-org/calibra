import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import type { MemberRole } from "#authz/roles";
import { type AiError, AiErrors } from "#exceptions/ai_error";
import type Product from "#models/product";
import type ProductVariation from "#models/product_variation";
import type { McpRequestContext } from "#services/ai/grant_types";
import {
    AI_BUDGET_HARD_CEILINGS,
    AI_BUDGET_OVERFLOW,
    type AiBudgetLimits,
    type AiBudgetMetric,
    type AiBudgetOverrides,
    budgetDay,
    budgetLimitsFor,
} from "#services/ai/policy_defaults";
import { trackMcpWrite } from "#services/ai/request_log";
import { ActorDirectory } from "#services/members/actor_directory";
import { CURRENT_PRICE_SQL } from "#services/merchandising/catalog_sql";
import { loadDeals } from "#services/merchandising/deal_service";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { resolvePrice } from "#services/price_resolver";
import { currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";

/**
 * The AI budgets (`docs/mcp.md` §7.4): per member and Asia/Tehran day counters in `ai_budget_usage`,
 * per entity and day price baselines in `ai_price_baselines`, and the per-request caps (coupon and
 * deal discounts). Everything runs **on the request transaction** with a row lock on the counter or
 * baseline row, so parallel calls of one member cannot overshoot and a rolled-back write never
 * counts.
 *
 * Two ways in, one rule set:
 * - execution ({@link BudgetService}): the write controllers and `enforceMcpPolicy` call it per item
 *   while the change happens; over a budget it throws (and bells the owners, §7.8);
 * - dry run ({@link dryRunBudgets}): the plans service hands it a rendered change set and gets the
 *   budgets it would exceed back, to choose the tier (§4.6 step 5). Nothing is written or locked.
 *
 * What going over does follows {@link AI_BUDGET_OVERFLOW}: `tier3` is approvable (409
 * `E_AI_BUDGET_EXCEEDED`, `approvable: true`) unless the total also passes the metric's hard
 * ceiling; `plan_required` answers 409 `E_MCP_PLAN_REQUIRED`; the rest are never approvable. An
 * approved over-budget plan operation lifts, for that operation only, the budgets the approver saw it
 * go over (the plan's stored `rendered.budgets`) and no other; usage is still recorded and hard
 * ceilings still hold (§7.2).
 */

/** Who spends: the member a grant acts for, with the limits of their role. */
export interface BudgetSubject {
    tenantId: number;
    userId: number;
    role: MemberRole;
    budgets: AiBudgetOverrides | null;
    /**
     * The budgets an approved over-budget (tier 3) plan was approved for, when the request applies one
     * of its operations; empty otherwise. Only these are lifted, and only where approvable.
     */
    approvedMetrics: readonly AiBudgetMetric[];
    /** The request applies a plan operation (bulk work is not "single-item" work). */
    viaPlan: boolean;
}

/** A budget a change goes over. */
export interface BudgetVerdict {
    metric: AiBudgetMetric;
    limit: number;
    used: number;
    attempted: number;
    approvable: boolean;
}

/** The budget subject of a grant request. */
export function budgetSubjectOf(mcp: McpRequestContext): BudgetSubject {
    return {
        tenantId: mcp.grant.tenantId,
        userId: mcp.grant.userId,
        role: mcp.grant.role,
        budgets: mcp.policy.budgets,
        approvedMetrics: mcp.planTier === 3 && mcp.planApprovalReason === "over_budget" ? (mcp.planApprovedMetrics ?? []) : [],
        viaPlan: mcp.planRowId !== undefined && mcp.planRowId !== null,
    };
}

function limitsOf(subject: BudgetSubject): AiBudgetLimits {
    return budgetLimitsFor(subject.role, subject.budgets);
}

/** Two decimals: percentages in `meta` stay readable. */
function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

/**
 * Whether going over `metric` with a total of `total` can be approved in the dashboard: only the
 * `tier3` budgets, and only below their hard ceiling.
 */
function isApprovable(metric: AiBudgetMetric, total: number): boolean {
    if (AI_BUDGET_OVERFLOW[metric] !== "tier3") return false;
    const ceiling = AI_BUDGET_HARD_CEILINGS[metric];
    return ceiling === undefined || total <= ceiling;
}

function verdict(metric: AiBudgetMetric, limit: number, used: number, attempted: number, total: number): BudgetVerdict {
    return { metric, limit, used, attempted, approvable: isApprovable(metric, total) };
}

/** Whether an approved over-budget plan lifts this verdict for the operation being applied. */
function lifted(subject: BudgetSubject, v: BudgetVerdict): boolean {
    return v.approvable && subject.approvedMetrics.includes(v.metric);
}

/** The refusal for a verdict (§4.10, §6.6). */
export function budgetError(v: BudgetVerdict): AiError {
    if (AI_BUDGET_OVERFLOW[v.metric] === "plan_required") return AiErrors.planRequired("products_bulk_preview");
    return AiErrors.budgetExceeded({
        metric: v.metric,
        limit: v.limit,
        used: v.used,
        attempted: v.attempted,
        approvable: v.approvable,
        ...(AI_BUDGET_OVERFLOW[v.metric] === "export_plan" ? { hint: "customers_export_preview" } : {}),
    });
}

/** Persian names of the budgets for the owners' bell (`notifications.ai_budget_hit`). */
const METRIC_LABELS: Readonly<Record<AiBudgetMetric, string>> = {
    price_drift_max_pct: "تغییر قیمت",
    products_touched_per_day: "محصولات ویرایش‌شده",
    bulk_items_max: "اقلام هر تغییر گروهی",
    bulk_items_per_day: "اقلام تغییرهای گروهی",
    coupon_max_percent: "درصد تخفیف",
    coupon_max_fixed_rial: "مبلغ تخفیف",
    trash_per_day: "حذف",
    customer_rows_per_day: "اطلاعات مشتری",
    customer_export_max_rows: "خروجی مشتریان",
    writes_per_day: "تغییرها",
};

/**
 * Bells the shop's owners that a member hit an AI budget (`ai.budget_hit`, §7.8). Runs after the
 * response in the shop's own tenant transaction: the refused request rolls back, and the bell must
 * not roll back with it. One unread bell per member, metric and day.
 */
export function notifyBudgetHit(subject: BudgetSubject, metric: AiBudgetMetric): void {
    trackMcpWrite("ai_budget_hit", () =>
        forEachTenant(async (tenantId) => {
            const labels = await ActorDirectory.labels(tenantId, [subject.userId], currentTrx());
            await notifyAdmins({
                type: "ai.budget_hit",
                titleKey: "notifications.ai_budget_hit.title",
                bodyKey: "notifications.ai_budget_hit.body",
                params: { member: labels.get(subject.userId)?.label ?? "", metric: METRIC_LABELS[metric] },
                minRole: "owner",
                dedupeKey: `ai.budget_hit:${subject.userId}:${metric}:${budgetDay()}`,
            });
        }, subject.tenantId),
    );
}

/** Throws the verdict's refusal after queueing the owners' bell. */
function refuse(subject: BudgetSubject, v: BudgetVerdict): never {
    notifyBudgetHit(subject, v.metric);
    throw budgetError(v);
}

function counterBindings(subject: BudgetSubject, metric: AiBudgetMetric, entityKey: string): string[] {
    return [String(subject.tenantId), String(subject.userId), budgetDay(), metric, entityKey];
}

/**
 * The member's counter row of `metric` for today, created when missing and locked `FOR UPDATE` for
 * the rest of the request transaction. Returns its amount.
 */
export async function lockCounter(
    trx: TransactionClientContract,
    subject: BudgetSubject,
    metric: AiBudgetMetric,
    entityKey = "",
): Promise<number> {
    const bindings = counterBindings(subject, metric, entityKey);
    await trx.rawQuery(
        `INSERT INTO ai_budget_usage (tenant_id, user_id, day, metric, entity_key, amount)
         VALUES (?, ?, ?, ?, ?, 0) ON CONFLICT DO NOTHING`,
        bindings,
    );
    const result = await trx.rawQuery(
        `SELECT amount FROM ai_budget_usage
          WHERE tenant_id = ? AND user_id = ? AND day = ? AND metric = ? AND entity_key = ? FOR UPDATE`,
        bindings,
    );
    return Number((result.rows as Array<{ amount: string | number }>)[0]?.amount ?? 0);
}

/** Adds `amount` to the member's counter of `metric` for today (`INSERT … ON CONFLICT DO UPDATE`). */
export async function addToCounter(
    trx: TransactionClientContract,
    subject: BudgetSubject,
    metric: AiBudgetMetric,
    amount: number,
    entityKey = "",
): Promise<void> {
    if (amount <= 0) return;
    await trx.rawQuery(
        `INSERT INTO ai_budget_usage (tenant_id, user_id, day, metric, entity_key, amount)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, user_id, day, metric, entity_key)
         DO UPDATE SET amount = ai_budget_usage.amount + EXCLUDED.amount`,
        [...counterBindings(subject, metric, entityKey), amount],
    );
}

/** The member's counter of `metric` for today without locking it (dry runs). */
async function readCounter(trx: TransactionClientContract, subject: BudgetSubject, metric: AiBudgetMetric): Promise<number> {
    const result = await trx.rawQuery(
        `SELECT amount FROM ai_budget_usage
          WHERE tenant_id = ? AND user_id = ? AND day = ? AND metric = ? AND entity_key = ?`,
        counterBindings(subject, metric, ""),
    );
    return Number((result.rows as Array<{ amount: string | number }>)[0]?.amount ?? 0);
}

/**
 * Locks the counter, refuses when `amount` more would pass the limit (unless an approved over-budget
 * plan lifts it), then records the spend.
 */
async function spend(
    trx: TransactionClientContract,
    subject: BudgetSubject,
    metric: AiBudgetMetric,
    amount: number,
): Promise<void> {
    if (amount <= 0) return;
    const limit = limitsOf(subject)[metric];
    const used = await lockCounter(trx, subject, metric);
    if (used + amount > limit) {
        const v = verdict(metric, limit, used, amount, used + amount);
        if (!lifted(subject, v)) refuse(subject, v);
    }
    await addToCounter(trx, subject, metric, amount);
}

/** An entity whose effective selling price a write changes (Rial minor units). */
export interface PriceChange {
    kind: "product" | "variation";
    id: number;
    /** The effective price before the write (`null` = none). */
    before: number | null;
    /** The effective price after the write (`null` = none). */
    after: number | null;
}

/** A coupon or deal discount a write sets. */
export interface DiscountChange {
    /** Percent off (`percent` coupons); `null` when the discount is an amount. */
    percent: number | null;
    /** Rial off (`fixed_*` coupons, a deal's `regular − deal_price`); `null` for percent coupons. */
    fixedRial: number | null;
    /** For a fixed amount off one product: the lowest effective price it applies to, to cap it as a percent. */
    lowestPriceRial: number | null;
}

/** The checks of one discount against the coupon budgets, as verdicts (no counters involved). */
function discountVerdicts(limits: AiBudgetLimits, change: DiscountChange): BudgetVerdict[] {
    const out: BudgetVerdict[] = [];
    const percentLimit = limits.coupon_max_percent;
    if (change.percent !== null && change.percent > percentLimit) {
        out.push(verdict("coupon_max_percent", percentLimit, 0, change.percent, change.percent));
    }
    if (change.fixedRial !== null && change.fixedRial > limits.coupon_max_fixed_rial) {
        out.push(verdict("coupon_max_fixed_rial", limits.coupon_max_fixed_rial, 0, change.fixedRial, change.fixedRial));
    }
    if (change.fixedRial !== null && change.lowestPriceRial !== null && change.lowestPriceRial > 0) {
        const asPercent = round2((change.fixedRial * 100) / change.lowestPriceRial);
        if (asPercent > percentLimit) out.push(verdict("coupon_max_percent", percentLimit, 0, asPercent, asPercent));
    }
    return out;
}

/** Drift of `price` from `baseline` in percent (0 when there is no usable baseline). */
function driftPercent(baseline: number, price: number): number {
    if (baseline <= 0) return 0;
    return round2((Math.abs(price - baseline) * 100) / baseline);
}

/**
 * A product's effective selling price as it stands in memory (live product-wide deal → live sale →
 * regular), for the price-drift budget. Call {@link loadProductDeals} once first.
 */
export function productEffectivePrice(product: Product): number | null {
    const price = resolvePrice(product as never, null).effectivePrice;
    return price === null ? null : Number(price);
}

/**
 * A variation's effective selling price as it stands in memory (live product-wide deal → the
 * variation's live sale → its regular price, falling back to the parent's), for the price-drift
 * budget. Call {@link loadProductDeals} on the parent once first.
 */
export function variationEffectivePrice(product: Product, variation: ProductVariation): number | null {
    const price = resolvePrice(product as never, variation).effectivePrice;
    return price === null ? null : Number(price);
}

/** Loads the deals {@link productEffectivePrice} and {@link variationEffectivePrice} need (once per product). */
export async function loadProductDeals(product: Product): Promise<void> {
    await loadDeals(product);
}

/**
 * The lowest effective price (live deal → live sale → regular) among the given products and the
 * products of the given categories, or `null` when none has a price.
 */
export async function lowestEffectivePrice(
    productIds: readonly number[],
    categoryIds: readonly number[],
): Promise<number | null> {
    if (productIds.length === 0 && categoryIds.length === 0) return null;
    const trx = currentTrx();
    const query = trx
        .from("products")
        .whereNull("products.deleted_at")
        .where((sub) => {
            if (productIds.length > 0) sub.orWhereIn("products.id", [...productIds]);
            if (categoryIds.length > 0) {
                sub.orWhereExists((link) =>
                    link
                        .from("product_category_links")
                        .whereColumn("product_category_links.product_id", "products.id")
                        .whereIn("product_category_links.category_id", [...categoryIds]),
                );
            }
        })
        .select(trx.raw(`MIN(${CURRENT_PRICE_SQL}) AS lowest`));
    const row = (await query.first()) as { lowest: string | number | null } | null;
    return row?.lowest === null || row?.lowest === undefined ? null : Number(row.lowest);
}

/**
 * Execution-time budgets for grant requests. Every function is a no-op without `ctx.mcp` (dashboard
 * requests are never budgeted), runs on the request transaction, and throws the refusal of the first
 * budget the change goes over.
 */
export const BudgetService = {
    /** `writes_per_day`: one per write request (`enforceMcpPolicy`); refused until tomorrow when spent. */
    async consumeWrite(mcp: McpRequestContext): Promise<void> {
        await spend(currentTrx(), budgetSubjectOf(mcp), "writes_per_day", 1);
    },

    /** `bulk_items_per_day`: the items of a plan operation as it is applied. */
    async consumeBulkItems(mcp: McpRequestContext, items: number): Promise<void> {
        await spend(currentTrx(), budgetSubjectOf(mcp), "bulk_items_per_day", items);
    },

    /** `trash_per_day`: per item trashed or deleted (products, batch deletes, zones, methods, rates, replies). */
    async consumeTrash(mcp: McpRequestContext | undefined, items = 1): Promise<void> {
        if (!mcp) return;
        await spend(currentTrx(), budgetSubjectOf(mcp), "trash_per_day", items);
    },

    /**
     * `products_touched_per_day`: distinct products changed through single-item tools. A product
     * counts once a day (its `product:<id>` marker row); plan operations are bulk work and do not count.
     * Over the budget the change needs a plan (409 `E_MCP_PLAN_REQUIRED`, hint `products_bulk_preview`).
     */
    async touchProducts(mcp: McpRequestContext | undefined, productIds: readonly number[]): Promise<void> {
        if (!mcp) return;
        const subject = budgetSubjectOf(mcp);
        if (subject.viaPlan) return;
        const trx = currentTrx();
        const fresh: number[] = [];
        for (const id of new Set(productIds)) {
            const inserted = await trx.rawQuery(
                `INSERT INTO ai_budget_usage (tenant_id, user_id, day, metric, entity_key, amount)
                 VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING RETURNING amount`,
                counterBindings(subject, "products_touched_per_day", `product:${id}`),
            );
            if ((inserted.rows as unknown[]).length > 0) fresh.push(id);
        }
        await spend(trx, subject, "products_touched_per_day", fresh.length);
    },

    /**
     * `price_drift_max_pct`: the first AI write that touches an entity on a day stores its effective
     * price as the shop-wide baseline (shared by every member and grant), then any write whose new
     * effective price drifts from it by more than the limit is refused (approvable, tier 3).
     */
    async checkPriceChange(mcp: McpRequestContext | undefined, change: PriceChange): Promise<void> {
        if (!mcp || change.before === null || change.after === null || change.before === change.after) return;
        const subject = budgetSubjectOf(mcp);
        const trx = currentTrx();
        const bindings = [String(subject.tenantId), budgetDay(), change.kind, String(change.id)];
        await trx.rawQuery(
            `INSERT INTO ai_price_baselines (tenant_id, day, entity_kind, entity_id, baseline_rial)
             VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
            [...bindings, change.before],
        );
        const result = await trx.rawQuery(
            `SELECT baseline_rial FROM ai_price_baselines
              WHERE tenant_id = ? AND day = ? AND entity_kind = ? AND entity_id = ? FOR UPDATE`,
            bindings,
        );
        const baseline = Number((result.rows as Array<{ baseline_rial: string | number }>)[0]?.baseline_rial ?? 0);
        const limit = limitsOf(subject).price_drift_max_pct;
        const attempted = driftPercent(baseline, change.after);
        if (attempted <= limit) return;
        const v = verdict("price_drift_max_pct", limit, driftPercent(baseline, change.before), attempted, attempted);
        if (lifted(subject, v)) return;
        refuse(subject, v);
    },

    /** `coupon_max_percent` / `coupon_max_fixed_rial` for a coupon or deal discount. */
    async checkDiscount(mcp: McpRequestContext | undefined, change: DiscountChange): Promise<void> {
        if (!mcp) return;
        const subject = budgetSubjectOf(mcp);
        for (const v of discountVerdicts(limitsOf(subject), change)) {
            if (lifted(subject, v)) continue;
            refuse(subject, v);
        }
    },
};

/** A rendered change set, as the plans service computes it from the stored operations (§4.6 step 4). */
export interface BudgetChangeSet {
    /** Write requests the plan sends. */
    writes?: number;
    /** Items across the plan's operations (`bulk_items_max`, `bulk_items_per_day`). */
    bulkItems?: number;
    /** Items the plan trashes or deletes. */
    trash?: number;
    /** Effective price changes, per entity. */
    prices?: readonly PriceChange[];
    /** Coupon and deal discounts the plan sets. */
    discounts?: readonly DiscountChange[];
    /** Customer identity rows the plan serves (a customer export: `customer_export_max_rows`, a hard cap). */
    customerRows?: number;
}

/**
 * The budgets `changes` would exceed for `subject`, without writing or locking anything (§4.6 step
 * 5, §7.4 "plan creation runs the same functions as a dry run"). An empty list means the plan fits.
 * Price drift reads today's baseline, or takes the entity's current price as the baseline when there
 * is none yet. Over a verdict with `approvable: false` the plan is refused; otherwise it is tier 3.
 */
export async function dryRunBudgets(
    trx: TransactionClientContract,
    subject: BudgetSubject,
    changes: BudgetChangeSet,
): Promise<BudgetVerdict[]> {
    const limits = limitsOf(subject);
    const out: BudgetVerdict[] = [];
    const counted: Array<[AiBudgetMetric, number | undefined]> = [
        ["writes_per_day", changes.writes],
        ["bulk_items_per_day", changes.bulkItems],
        ["trash_per_day", changes.trash],
    ];
    for (const [metric, amount] of counted) {
        if (!amount || amount <= 0) continue;
        const used = await readCounter(trx, subject, metric);
        if (used + amount > limits[metric]) out.push(verdict(metric, limits[metric], used, amount, used + amount));
    }
    const bulk = changes.bulkItems ?? 0;
    if (bulk > limits.bulk_items_max) out.push(verdict("bulk_items_max", limits.bulk_items_max, 0, bulk, bulk));
    if (changes.customerRows && changes.customerRows > limits.customer_export_max_rows) {
        out.push(
            verdict("customer_export_max_rows", limits.customer_export_max_rows, 0, changes.customerRows, changes.customerRows),
        );
    }
    for (const change of changes.prices ?? []) {
        if (change.before === null || change.after === null || change.before === change.after) continue;
        const row = (await trx
            .from("ai_price_baselines")
            .where("tenant_id", String(subject.tenantId))
            .where("day", budgetDay())
            .where("entity_kind", change.kind)
            .where("entity_id", String(change.id))
            .select("baseline_rial")
            .first()) as { baseline_rial: string | number } | null;
        const baseline = row ? Number(row.baseline_rial) : change.before;
        const attempted = driftPercent(baseline, change.after);
        if (attempted > limits.price_drift_max_pct) {
            out.push(
                verdict(
                    "price_drift_max_pct",
                    limits.price_drift_max_pct,
                    driftPercent(baseline, change.before),
                    attempted,
                    attempted,
                ),
            );
        }
    }
    for (const change of changes.discounts ?? []) out.push(...discountVerdicts(limits, change));
    return out;
}
