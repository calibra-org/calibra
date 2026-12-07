import type { AiBudgetMetric } from "#services/ai/policy_defaults";

/**
 * The frozen plan contract (`docs/mcp.md` §4.6, §7.2, §7.3): statuses, kinds, tiers, deadlines,
 * operations, the customer-export query and the `McpPlan` wire shape. `apps/mcp` proposes operations;
 * the API validates them, hashes them (`#services/ai/plan_hash`), renders the diff from the database,
 * decides the tier, and consumes each operation once. The CHECK constraints of
 * `1750047600000_create_mcp_plans_tables.ts` mirror the lists below; change both together.
 */

/** One status set, used everywhere. */
export const PLAN_STATUSES = [
    "previewed",
    "awaiting_approval",
    "approved",
    "denied",
    "applying",
    "applied",
    "partially_applied",
    "failed",
    "expired",
    "cancelled",
] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/** Statuses that count against the open-plan cap and can still move forward. */
export const OPEN_PLAN_STATUSES = [
    "previewed",
    "awaiting_approval",
    "approved",
    "applying",
] as const satisfies readonly PlanStatus[];

/** Terminal statuses. */
export const FINAL_PLAN_STATUSES = [
    "denied",
    "applied",
    "partially_applied",
    "failed",
    "expired",
    "cancelled",
] as const satisfies readonly PlanStatus[];

/** v1 kinds. Phase 2 adds `refund`, `paid_cancel`, `message`. */
export const PLAN_KINDS = ["products_bulk", "variations_bulk", "destructive", "over_budget", "customer_export"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

/** 2: preview then `plan_apply`; 3: a person approves in the dashboard first. Computed by the API only. */
export type PlanTier = 2 | 3;

/** Why a plan needs approval (tier 3 only). */
export const PLAN_APPROVAL_REASONS = ["customer_export", "over_budget"] as const;
export type PlanApprovalReason = (typeof PLAN_APPROVAL_REASONS)[number];

/** State deadlines in seconds (§4.6). */
export const PLAN_DEADLINE_SECONDS = {
    previewed: 15 * 60,
    awaiting_approval: 24 * 60 * 60,
    /** Time to claim an approved plan. */
    approved: 60 * 60,
    applying: 15 * 60,
    /** `applying` deadline of a `customer_export` plan. */
    applyingExport: 60 * 60,
} as const;

/** Caps (§4.6, §7.5). */
export const PLAN_LIMITS = {
    /** Open plans per grant (`E_MCP_PLAN_LIMIT`). */
    openPerGrant: 20,
    operationsPerPlan: 50,
    /** Bytes of the whole `POST /mcp/plans` body. */
    bodyBytes: 256 * 1024,
    itemsPerOperation: 100,
    /** Customer rows per `export/next` page. */
    exportPageRows: 100,
    aiNoteChars: 500,
} as const;

/** One proposed operation in `POST /mcp/plans`. `route` is a route name of `MCP_ROUTE_POLICY`. */
export interface PlanOperationInput {
    route: string;
    method: "POST" | "PUT" | "PATCH" | "DELETE";
    /** The concrete path, e.g. `/api/v1/admin/products/batch`. */
    path: string;
    body: Record<string, unknown> | null;
}

/** Fields a customer export may carry (§4.6). */
export const EXPORT_FIELDS = ["name", "phone", "email", "address", "city", "orders_count", "total_spent", "tags"] as const;
export type ExportField = (typeof EXPORT_FIELDS)[number];

/** The customer-export filter; the API canonicalises it (sorted keys, folded `q`, sorted ids). */
export interface CustomerExportQuery {
    q?: string;
    tag_ids?: number[];
    segment_id?: number;
    status?: "active" | "blocked";
    has_orders?: boolean;
    created_from?: string;
    created_to?: string;
}

/** `POST /api/v1/admin/mcp/plans` body for the write kinds. */
export interface CreateWritePlanInput {
    kind: Exclude<PlanKind, "customer_export">;
    tool: string;
    operations: PlanOperationInput[];
    ai_note?: string;
}

/** `POST /api/v1/admin/mcp/plans` body for a customer export. */
export interface CreateExportPlanInput {
    kind: "customer_export";
    tool: string;
    query: CustomerExportQuery;
    fields: ExportField[];
    ai_note?: string;
}

export type CreatePlanInput = CreateWritePlanInput | CreateExportPlanInput;

/** One item of the rendered diff: a field's value before and after. */
export interface RenderedItem {
    entity_kind: string;
    entity_id: number;
    name: string | null;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
}

/** A budget the plan touches, from the API's dry run. */
export interface RenderedBudget {
    metric: AiBudgetMetric;
    limit: number;
    used: number;
    attempted: number;
    over: boolean;
    approvable: boolean;
}

/**
 * The API-computed diff (`mcp_plans.rendered`): rebuilt from the stored operations and the current
 * database state for the approval page. Nothing in it comes from `apps/mcp` except through the
 * stored operations.
 */
export interface RenderedPlan {
    count: number;
    items: RenderedItem[];
    /** Total change of effective selling prices in Rial. */
    rial_delta: number;
    /** Ids that no longer exist and will be skipped. */
    skipped: Array<{ entity_kind: string; entity_id: number; reason: string }>;
    budgets: RenderedBudget[];
    /** Destructive plans: what else the change touches (methods of a zone, open orders, …). */
    affected?: Record<string, number>;
    /** Customer exports: the canonical filter, the fields and the count. */
    export?: { query: CustomerExportQuery; fields: ExportField[]; count: number };
}

/** The summary `complete` derives from the operation rows. */
export interface PlanResult {
    applied: number;
    skipped: Array<{ id: number; reason: string }>;
    failed: Array<{ idx: number; error: string }>;
}

/**
 * One operation of a plan. The grant's own plan reads (`show`, `claim`) add the stored request
 * (`method`, `path`, `body`) and whether it was consumed, so the stateless `plan_apply` can replay
 * each operation exactly as it was hashed; the dashboard's approval views carry only the summary.
 */
export interface McpPlanOperation {
    idx: number;
    route: string;
    item_count: number;
    method?: string;
    path?: string;
    body?: Record<string, unknown> | null;
    consumed?: boolean;
}

/** The `McpPlan` wire shape every plan endpoint answers. */
export interface McpPlan {
    id: string;
    kind: PlanKind;
    tool: string;
    tier: PlanTier;
    status: PlanStatus;
    approval_reason: PlanApprovalReason | null;
    rendered: RenderedPlan;
    operations: Array<McpPlanOperation>;
    export?: { fields: ExportField[]; count: number; served: number };
    expires_at: string;
    /** Tier 3 only: `https://dashboard.<d>/<slug>/ai/approvals/mpl_…` (no PII, not pre-authenticated). */
    approval_url: string | null;
    created_at: string;
    decided_at: string | null;
    applied_at: string | null;
    result: PlanResult | null;
}

/** `POST /mcp/plans/:public_id/export/next` answer. */
export interface ExportPage {
    rows: Array<Partial<Record<ExportField, unknown>> & { id: number }>;
    served: number;
    remaining: number;
    done: boolean;
}
