import type { HttpContext } from "@adonisjs/core/http";
import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";

import { TeamErrors } from "#exceptions/team_error";
import Account from "#models/account";
import { ReauthService } from "#services/auth/reauth_service";
import { reauthValidator } from "#validators/team/team_validator";

/**
 * `POST /api/v1/staff/auth/reauth { password }` (`docs/multi-workspace.md` §4.2): proves the person
 * at the keyboard still knows the account password before an owner closes a shop or hands it to
 * someone else. Answers a five-minute, single-use `rat_` token bound to this account and this `act_`
 * token. A wrong password is 422 `E_REAUTH_FAILED` on `password`; an impersonation token never gets
 * here (`accountAuth({ impersonation: "refuse" })`).
 */
export default class StaffReauthController {
    async store(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const { password } = await ctx.request.validateUsing(reauthValidator);
        const account = await Account.query({ client: db.connection("postgres_admin") })
            .where("id", String(ctx.account!.id))
            .whereNull("deactivated_at")
            .firstOrFail();
        const ok = await hash.use("scrypt").verify(account.passwordHash, password);
        if (!ok) throw TeamErrors.reauthFailed();
        const issued = await ReauthService.issue(account.id, String(ctx.accountToken!.identifier));
        return { data: { reauth_token: issued.token, expires_in: issued.expiresIn } };
    }
}
