import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import Account from "#models/account";

/**
 * Console → Accounts. Per-column filters / sorts via the TableView grammar; the `q` extra (email,
 * phone digits or name) is applied controller-side on the `postgres_admin` builder.
 */
export const platformAccountsView = createTableView({
    model: Account,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
        last_login_at: { type: "datetime", filterable: true, orderable: true },
        email_verified_at: { type: "datetime", filterable: true, orderable: true },
        phone_verified_at: { type: "datetime", filterable: true, orderable: true },
        deactivated_at: { type: "datetime", filterable: true, orderable: true },
        max_shops: { type: "number", filterable: true, orderable: true },
    },
    defaultSort: [
        ["created_at", "desc"],
        ["id", "desc"],
    ],
});

export type PlatformAccountsViewQuery = InferTableViewQuery<typeof platformAccountsView>;
