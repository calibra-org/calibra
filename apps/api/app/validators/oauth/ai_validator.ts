import vine from "@vinejs/vine";

import { GRANT_ACCESS, STAFF_MODES, UNVERIFIED_CLIENT_MODES } from "#services/ai/grant_types";
import { PLAN_STATUSES } from "#services/ai/plan_types";
import { AI_BUDGET_METRICS, MEDIA_IMPORT_HOSTS_MAX } from "#services/ai/policy_defaults";
import { adminAiActivityView, adminAiConnectionEventsView } from "#table_views/admin/ai_activity";
import { adminAiApprovalsView } from "#table_views/admin/ai_approvals";
import { adminAiConnectionsView } from "#table_views/admin/ai_connections";

/**
 * Request bodies of the dashboard's AI endpoints (`docs/mcp.md` §4.2–§4.4). A missing re-auth proof
 * passes validation and is answered like a spent one (403 `E_REAUTH_REQUIRED`).
 */

const reauthToken = vine.string().maxLength(128).optional();

/** `POST /admin/ai/authorizations`. */
export const aiAuthorizationValidator = vine.compile(
    vine.object({
        request_id: vine.string().trim().maxLength(64),
        access: vine.enum(GRANT_ACCESS),
        reauth_token: reauthToken,
    }),
);

/** `POST /admin/ai/personal-tokens`. */
export const aiPersonalTokenValidator = vine.compile(
    vine.object({
        name: vine.string().trim().minLength(1).maxLength(120),
        access: vine.enum(GRANT_ACCESS),
        expires_in_days: vine
            .enum([7, 30, 90, 365] as const)
            .nullable()
            .optional(),
        reauth_token: reauthToken,
    }),
);

/** `DELETE /admin/ai/connections` (owner): the `ai.disconnect_all` re-auth proof. */
export const aiDisconnectAllValidator = vine.compile(
    vine.object({
        reauth_token: reauthToken,
    }),
);

/** `GET /admin/ai/connections`: the TableView grammar plus `scope`. */
export const aiConnectionsListValidator = adminAiConnectionsView.compileStrict({
    extras: { scope: vine.enum(["mine", "all"] as const).optional() },
    defaultLimit: 50,
});

const budgetRole = vine
    .object(
        Object.fromEntries(
            AI_BUDGET_METRICS.map((metric) => [metric, vine.number().withoutDecimals().min(0).max(1_000_000_000_000).optional()]),
        ),
    )
    .optional();

/**
 * `PATCH /admin/ai/policy`: any subset of the policy. `budgets` is partial per role and merges into
 * the stored overrides; `null` for a metric is not accepted (send the default value instead), and
 * `budgets: null` resets every override. Host names are checked further in the controller (no IP
 * literals).
 */
export const aiPolicyUpdateValidator = vine.compile(
    vine.object({
        enabled: vine.boolean().optional(),
        staff_mode: vine.enum(STAFF_MODES).optional(),
        self_approve: vine.boolean().optional(),
        unverified_clients: vine.enum(UNVERIFIED_CLIENT_MODES).optional(),
        media_import_hosts: vine
            .array(
                vine
                    .string()
                    .trim()
                    .maxLength(253)
                    .regex(/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/),
            )
            .maxLength(MEDIA_IMPORT_HOSTS_MAX)
            .optional(),
        budgets: vine.object({ owner: budgetRole, admin: budgetRole, staff: budgetRole }).nullable().optional(),
    }),
);

/** `GET /admin/ai/approvals`: the TableView grammar plus a `status` shortcut. */
export const aiApprovalsListValidator = adminAiApprovalsView.compileStrict({
    extras: { status: vine.enum(PLAN_STATUSES).optional() },
    defaultLimit: 50,
});

/** `POST /admin/ai/approvals/:public_id/approve`: the `ai.approve:<mpl_id>` re-auth proof. */
export const aiApproveValidator = vine.compile(
    vine.object({
        reauth_token: reauthToken,
    }),
);

/** `GET /admin/ai/activity`: the TableView grammar plus `scope` and `pii`. */
export const aiActivityListValidator = adminAiActivityView.compileStrict({
    extras: {
        scope: vine.enum(["mine", "all"] as const).optional(),
        pii: vine.boolean().optional(),
    },
    defaultLimit: 50,
});

/** `GET /admin/ai/activity/connections`: the TableView grammar plus `scope`. */
export const aiConnectionEventsListValidator = adminAiConnectionEventsView.compileStrict({
    extras: { scope: vine.enum(["mine", "all"] as const).optional() },
    defaultLimit: 50,
});
