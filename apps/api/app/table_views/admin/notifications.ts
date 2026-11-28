import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import AdminNotification from "#models/admin_notification";

/**
 * The signed-in admin's notifications (the topbar bell). The controller always scopes to the
 * caller's own rows; `read_at:isnull` filters to unread, `type:in:…` to kinds.
 */
export const adminNotificationsView = createTableView({
    model: AdminNotification,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        type: { type: "string", filterable: true, orderable: false },
        read_at: { type: "datetime", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["created_at", "desc"],
        ["id", "desc"],
    ],
});

export type AdminNotificationsViewQuery = InferTableViewQuery<typeof adminNotificationsView>;
