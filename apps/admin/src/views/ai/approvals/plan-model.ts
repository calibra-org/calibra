import type { StatusTone } from "#/components/StatusBadge";
import type { McpPlanRendered, McpPlanStatus } from "#/lib/queries/ai";
import type { MemberRole } from "#/lib/shop/capabilities";

/**
 * Pure rules of the approval page (`docs/mcp.md` §4.6, §7.3): how a rendered item's before → after
 * reads, which tone a plan status takes, and why a member may or may not approve. The page shows
 * only what the API rendered from the stored operations and the database; nothing here invents a
 * value, it only chooses how to print one.
 */

export type RenderedItem = McpPlanRendered["items"][number];

/** How one value of a diff prints. */
export type DiffValueKind = "empty" | "money" | "date" | "bool" | "list" | "number" | "text" | "object";

/** Fields that always hold Rial (minor units) in a rendered diff. */
const MONEY_FIELDS: ReadonlySet<string> = new Set([
    "regular_price",
    "sale_price",
    "effective_price",
    "deal_price",
    "amount_minor",
    "cost",
    "min_amount",
    "total_spent",
    "price",
]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Whether `field` holds money: a known price field, or one named `*_rial` / `*_minor`. */
export function isMoneyField(field: string): boolean {
    return MONEY_FIELDS.has(field) || field.endsWith("_rial") || field.endsWith("_minor");
}

/** How `value` of `field` prints: the field name decides money, the value decides the rest. */
export function valueKind(field: string, value: unknown): DiffValueKind {
    if (value === null || value === undefined || value === "") return "empty";
    if (typeof value === "boolean") return "bool";
    if (Array.isArray(value)) return "list";
    if (typeof value === "number") return isMoneyField(field) ? "money" : "number";
    if (typeof value === "string") {
        if (isMoneyField(field) && /^-?\d+$/.test(value)) return "money";
        return ISO_DATE.test(value) ? "date" : "text";
    }
    return "object";
}

/** Order-insensitive for id lists, deep for the rest: is `a` the same value as `b`? */
export function sameValue(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return false;
        const left = a.map((x) => JSON.stringify(x)).sort();
        const right = b.map((x) => JSON.stringify(x)).sort();
        return left.every((x, i) => x === right[i]);
    }
    if (typeof a === "object" && typeof b === "object" && a !== null && b !== null) {
        return JSON.stringify(a) === JSON.stringify(b);
    }
    return false;
}

export interface DiffRow {
    field: string;
    before: unknown;
    after: unknown;
    /** `false` for a field the API echoed unchanged (shown quietly). */
    changed: boolean;
}

/**
 * One rendered item as rows: every field named on either side, in the API's order (the `after`
 * side first, then fields only `before` names), with `effective_price` last because it sums up the
 * price fields above it.
 */
export function diffRows(item: Pick<RenderedItem, "before" | "after">): DiffRow[] {
    const fields = [...Object.keys(item.after), ...Object.keys(item.before).filter((key) => !Object.hasOwn(item.after, key))];
    const ordered = [
        ...fields.filter((field) => field !== "effective_price"),
        ...fields.filter((field) => field === "effective_price"),
    ];
    return ordered.map((field) => {
        const before = item.before[field];
        const after = item.after[field];
        return { field, before, after, changed: !sameValue(before, after) };
    });
}

/** One status maps to one tone everywhere (design system §6.7). */
const STATUS_TONES: Readonly<Record<McpPlanStatus, StatusTone>> = {
    previewed: "neutral",
    awaiting_approval: "warning",
    approved: "info",
    applying: "info",
    applied: "success",
    partially_applied: "warning",
    failed: "danger",
    denied: "neutral",
    expired: "neutral",
    cancelled: "neutral",
};

export function planStatusTone(status: McpPlanStatus): StatusTone {
    return STATUS_TONES[status];
}

/** Whether the plan still waits for a person (approve or deny). */
export function isOpenForDecision(status: McpPlanStatus): boolean {
    return status === "awaiting_approval";
}

/** Whether the requester or an approver can still deny it (an approved plan not yet claimed can be). */
export function isDeniable(status: McpPlanStatus): boolean {
    return status === "awaiting_approval" || status === "approved";
}

/**
 * Why the member sees (or does not see) the approve button, mirroring the API's rule (§7.3) so the
 * page can say it in words; `can_approve` from the API stays the only gate.
 *
 * - `you`: you may approve.
 * - `closed`: the plan no longer waits for a decision.
 * - `needsManager`: approving needs an admin or the owner (`ai.manage`); you can still deny your own.
 * - `ownerOnly`: an admin's own plan, and the owner has not turned on self-approval.
 * - `notAllowed`: anything else the API refused (a staff member's customer export, a changed role).
 */
export type ApproverReason = "you" | "closed" | "needsManager" | "ownerOnly" | "notAllowed";

export function approverReason(input: {
    status: McpPlanStatus;
    canApprove: boolean;
    role: MemberRole;
    canManage: boolean;
    isRequester: boolean;
    selfApprove: boolean;
}): ApproverReason {
    if (!isOpenForDecision(input.status)) return "closed";
    if (input.canApprove) return "you";
    if (!input.canManage) return "needsManager";
    if (input.role === "admin" && input.isRequester && !input.selfApprove) return "ownerOnly";
    return "notAllowed";
}

/** The re-auth purpose an approval is bound to (`ai.approve:<mpl_id>`, §7.3 step 4). */
export function approvePurpose(planId: string): string {
    return `ai.approve:${planId}`;
}

/** The handle shape of a plan (`mpl_` + 22 characters); anything else is not a page. */
export const PLAN_ID_RE = /^mpl_[A-Za-z0-9_-]{22}$/;

/**
 * Generic helper: `value` narrowed to one of `known`, or `null`. The page labels a field, an entity
 * kind, a skip reason or a budget it knows; anything newer prints the API's own key.
 */
function oneOf<T extends string>(known: readonly T[], value: string): T | null {
    return (known as readonly string[]).includes(value) ? (value as T) : null;
}

/** Fields the rendered diffs carry today (`apps/api/app/services/ai/plan_kinds.ts`). */
export const KNOWN_FIELDS = [
    "regular_price",
    "sale_price",
    "sale_starts_at",
    "sale_ends_at",
    "effective_price",
    "status",
    "category_ids",
    "tag_ids",
    "sku",
    "trashed",
    "deleted",
    "deal_price",
    "is_active",
    "discount_type",
    "amount_minor",
    "amount_percent",
    "working_days",
    "holidays",
    "windows",
    "enabled",
    "name",
    "title_default",
    "title_override",
    "label",
    "rate",
    "cost",
    "min_amount",
    "attribute_pins",
] as const;
export type KnownField = (typeof KNOWN_FIELDS)[number];

export function knownField(field: string): KnownField | null {
    return oneOf(KNOWN_FIELDS, field);
}

export const ENTITY_KINDS = [
    "product",
    "variation",
    "coupon",
    "deal",
    "shipping_zone",
    "shipping_method",
    "shipping_zone_method",
    "shipping_calendar",
    "delivery_slots",
    "tax_rate",
    "review_reply",
] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export function knownEntityKind(kind: string): EntityKind | null {
    return oneOf(ENTITY_KINDS, kind);
}

export const SKIP_REASONS = ["not_found", "not_variable", "target_not_found", "price_not_below_regular"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export function knownSkipReason(reason: string): SkipReason | null {
    return oneOf(SKIP_REASONS, reason);
}

/** What else a destructive plan takes with it (`rendered.affected`). */
export const AFFECTED_KEYS = ["methods", "zones"] as const;
export type AffectedKey = (typeof AFFECTED_KEYS)[number];

export function knownAffected(key: string): AffectedKey | null {
    return oneOf(AFFECTED_KEYS, key);
}

/** The budget metrics of §7.4, for labelling `rendered.budgets` and the policy table. */
export const BUDGET_METRIC_KEYS = [
    "price_drift_max_pct",
    "products_touched_per_day",
    "bulk_items_max",
    "bulk_items_per_day",
    "coupon_max_percent",
    "coupon_max_fixed_rial",
    "trash_per_day",
    "customer_rows_per_day",
    "customer_export_max_rows",
    "writes_per_day",
] as const;
export type BudgetMetricKey = (typeof BUDGET_METRIC_KEYS)[number];

export function knownBudgetMetric(metric: string): BudgetMetricKey | null {
    return oneOf(BUDGET_METRIC_KEYS, metric);
}
