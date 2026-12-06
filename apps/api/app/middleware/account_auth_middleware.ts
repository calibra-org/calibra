import { errors } from "@adonisjs/auth";
import type { AccessToken } from "@adonisjs/auth/access_tokens";
import { Secret } from "@adonisjs/core/helpers";
import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { ACCOUNT_TOKEN_PREFIX } from "#auth/staff_guard";
import { StaffRuleException } from "#exceptions/domain_exceptions";
import Account from "#models/account";
import { type Impersonation, impersonationOf } from "#services/auth/impersonation";

export interface AccountAuthOptions {
    /**
     * `allow` lets a console impersonation token through (only `GET /staff/me`, logout and
     * impersonation stop). The default refuses it with 403 `E_IMPERSONATION_SCOPE`: an operator never
     * gets the person's other shops, the switcher, invitations or profile changes.
     */
    impersonation?: "allow" | "refuse";
}

/**
 * A 401 rendered by Adonis' bearer-token JSON renderer (`{ errors: [{ message }] }`, localized):
 * a driver name without a renderer would answer a bare string instead.
 */
function unauthorized(): InstanceType<typeof errors.E_UNAUTHORIZED_ACCESS> {
    return new errors.E_UNAUTHORIZED_ACCESS("Unauthorized access", { guardDriverName: "access_tokens" });
}

/**
 * Authenticates account-level staff routes (`/api/v1/staff/*`, `docs/multi-workspace.md` §2.3) by a
 * global account token and stashes the account on `ctx.account` (plus `ctx.accountToken` and, for an
 * impersonation token, `ctx.accountImpersonation`). Hand-rolled like `platformAuth`, not a guard, so
 * `ctx.auth.user` keeps its `User` type.
 *
 * These routes carry no tenant (the tenant middleware skips `/api/v1/staff/`), so the token and the
 * account are read on `postgres_admin` and never wait behind a request transaction. A missing,
 * invalid or expired token, a deactivated account and a malformed impersonation marker → 401.
 */
export default class AccountAuthMiddleware {
    async handle(ctx: HttpContext, next: NextFn, options: AccountAuthOptions = {}) {
        const [type, raw] = ctx.request.header("authorization", "")!.split(" ");
        if (!type || type.toLowerCase() !== "bearer" || !raw || !raw.startsWith(ACCOUNT_TOKEN_PREFIX)) throw unauthorized();

        const token = await Account.accessTokens.verify(new Secret(raw));
        if (!token) throw unauthorized();
        const pin = impersonationOf(token);
        if (pin === "malformed") throw unauthorized();

        const account = await Account.find(token.tokenableId);
        if (!account || account.deactivatedAt) throw unauthorized();

        if (pin !== null && options.impersonation !== "allow") {
            throw new StaffRuleException(
                "E_IMPERSONATION_SCOPE",
                ctx.i18n.t(
                    "messages.errors.staff.impersonation_scope",
                    {},
                    "This is not available while you are signed in as a shop member from the console.",
                ),
                403,
            );
        }

        account.currentAccessToken = token;
        ctx.account = account;
        ctx.accountToken = token;
        ctx.accountImpersonation = pin;
        return next();
    }
}

declare module "@adonisjs/core/http" {
    interface HttpContext {
        account?: Account;
        accountToken?: AccessToken;
        accountImpersonation?: Impersonation | null;
    }
}
