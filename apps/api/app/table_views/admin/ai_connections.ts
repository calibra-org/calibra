import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import OauthGrant from "#models/oauth_grant";

/**
 * Connected AI apps (`docs/mcp.md` §4.3). The controller pre-scopes the builder to live grants, and
 * to the caller's own unless `scope=all` with `ai.manage`, so a forged `filter[]=user_id:eq:N` can
 * only narrow what the caller may already see.
 */
export const adminAiConnectionsView = createTableView({
    model: OauthGrant,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        kind: { type: "enum", values: ["oauth", "personal"], filterable: true, orderable: false },
        access: { type: "enum", values: ["read", "read_write"], filterable: true, orderable: false },
        user_id: { type: "bigint", filterable: true, orderable: false },
        name: { type: "string", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
        last_used_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["last_used_at", "desc"]],
});

export type AdminAiConnectionsViewQuery = InferTableViewQuery<typeof adminAiConnectionsView>;
