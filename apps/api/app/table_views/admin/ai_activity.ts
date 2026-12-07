import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import AdminAuditLog from "#models/admin_audit_log";
import McpRequestLog from "#models/mcp_request_log";

/**
 * The AI activity log (`docs/mcp.md` §4.5): one row per request an AI connection made
 * (`mcp_request_log`). The controller pre-scopes the builder to the caller's own connections unless
 * `scope=all` with `ai.manage`; `pii=true` keeps only requests that served customer rows.
 */
export const adminAiActivityView = createTableView({
    model: McpRequestLog,
    columns: {
        grant_id: { type: "bigint", filterable: true, orderable: false },
        user_id: { type: "bigint", filterable: true, orderable: false },
        tool: { type: "string", filterable: true, orderable: false },
        status: { type: "number", filterable: true, orderable: false },
        pii_rows: { type: "number", filterable: true, orderable: true },
        occurred_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["occurred_at", "desc"]],
});

export type AdminAiActivityViewQuery = InferTableViewQuery<typeof adminAiActivityView>;

/**
 * The connections tab of the activity page (§4.5): the shop's `ai_grant` audit rows (connections
 * created and revoked, and why).
 */
export const adminAiConnectionEventsView = createTableView({
    model: AdminAuditLog,
    columns: {
        action: { type: "string", filterable: true, orderable: false },
        entity_id: { type: "bigint", filterable: true, orderable: false },
        occurred_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["occurred_at", "desc"]],
});

export type AdminAiConnectionEventsViewQuery = InferTableViewQuery<typeof adminAiConnectionEventsView>;
