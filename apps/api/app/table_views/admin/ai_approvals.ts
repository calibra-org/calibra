import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import McpPlan from "#models/mcp_plan";
import { PLAN_KINDS, PLAN_STATUSES } from "#services/ai/plan_types";

/**
 * AI plans for the approvals page (`docs/mcp.md` §4.6). The controller pre-scopes the builder to the
 * caller's own plans unless they hold `ai.manage`, so a forged `filter[]=user_id:eq:N` can only narrow
 * what the caller may already see.
 */
export const adminAiApprovalsView = createTableView({
    model: McpPlan,
    columns: {
        status: { type: "enum", values: PLAN_STATUSES, filterable: true, orderable: false },
        kind: { type: "enum", values: PLAN_KINDS, filterable: true, orderable: false },
        tier: { type: "number", filterable: true, orderable: false },
        user_id: { type: "bigint", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
        expires_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["created_at", "desc"]],
});

export type AdminAiApprovalsViewQuery = InferTableViewQuery<typeof adminAiApprovalsView>;
