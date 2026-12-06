import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { isLiveMember } from "#authz/roles";
import { isAccountActive } from "#services/members/account_status";
import { maybeTenantId } from "#services/tenant_context";

/**
 * Gatekeeper for admin-only routes until P2-auth replaces it with the `staff` guard and the `member`
 * role gate (`docs/multi-workspace.md` §2.3). Always mounted after `auth`, so `ctx.auth.user` is
 * resolved; this middleware decides three things: that the user is a live `owner` or `admin`
 * membership (the matrix that admits `staff` ships with `member`), that (defense in depth on top of
 * RLS) the membership belongs to the tenant the request was scoped to, and that its account is not
 * deactivated.
 *
 * Non-owner callers get a localized 403 — never a 401 — so the caller knows the token is valid but
 * insufficient. A token whose user belongs to a *different* tenant than the one resolved from
 * `X-Raayti-Tenant` / `Host` (`tenant_context_middleware`) is rejected with `E_TENANT_MISMATCH`:
 * RLS already scopes every row read to `app.current_tenant`, so such a session would see an empty
 * shop — but failing loud here stops an owner of one shop from poking another shop's admin by swapping the
 * host, and surfaces the mismatch to the BFF so it can force a re-login (Phase 4 RULE B).
 */
export default class AdminMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        const user = ctx.auth.getUserOrFail();
        if (!isLiveMember(user, "admin")) {
            throw new Exception(
                ctx.i18n.t("messages.errors.auth.forbidden_admin", {}, "Only the shop's team can use the admin."),
                {
                    status: 403,
                    code: "E_FORBIDDEN_ADMIN",
                },
            );
        }

        /**
         * `tenant_context_middleware` runs server-level (before the router), so a tenant is normally
         * resolved by the time an admin route executes. When it is, the token's user must belong to
         * it. A null context (no `X-Raayti-Tenant`, no resolvable `Host`) is left to RLS to fail
         * closed — there is no tenant to mismatch against.
         */
        const tenantId = maybeTenantId();
        if (tenantId !== null && BigInt(user.tenantId) !== tenantId) {
            throw new Exception(ctx.i18n.t("messages.errors.auth.tenant_mismatch", {}, "Account does not belong to this shop"), {
                status: 403,
                code: "E_TENANT_MISMATCH",
            });
        }

        /**
         * A deactivated account's tokens are deleted when it is deactivated; this refuses any membership
         * token minted for it afterwards (console impersonation, a signup handoff in flight).
         */
        if (!(await isAccountActive(user.accountId))) {
            throw new Exception(
                ctx.i18n.t("messages.errors.auth.forbidden_admin", {}, "Only the shop's team can use the admin."),
                {
                    status: 403,
                    code: "E_FORBIDDEN_ADMIN",
                },
            );
        }

        return next();
    }
}
