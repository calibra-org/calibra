import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import Account from "#models/account";
import { staffError } from "#services/accounts/staff_errors";

/**
 * Ends a console impersonation (`docs/multi-workspace.md` §5.1). Called by the admin's "exit"
 * banner with the pinned token.
 */
export default class StaffImpersonationController {
    /**
     * `POST /api/v1/staff/auth/impersonation/stop` — closes the open `tenant_impersonation_events` rows
     * of this operator on the pinned shop for the account's membership there, and deletes **only** this
     * token: the member's own sessions and editor stay untouched. A token that is not an impersonation
     * token → 403 `E_NOT_IMPERSONATING`.
     */
    async stop(ctx: HttpContext) {
        const pin = ctx.accountImpersonation;
        const account = ctx.account!;
        if (!pin) {
            throw staffError(ctx, "E_NOT_IMPERSONATING", "not_impersonating", "This session is not a console sign-in.", 403);
        }
        const admin = db.connection("postgres_admin");
        await admin
            .from("tenant_impersonation_events")
            .where("tenant_id", pin.tenantId)
            .where("platform_user_id", pin.operatorId)
            .whereIn(
                "target_user_id",
                admin.from("users").select("id").where("tenant_id", String(pin.tenantId)).where("account_id", String(account.id)),
            )
            .whereNull("ended_at")
            .update({ ended_at: DateTime.utc().toJSDate() });
        await Account.accessTokens.delete(account, ctx.accountToken!.identifier);
        return { data: { ended: true } };
    }
}
