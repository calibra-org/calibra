import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import type ComposerSession from "#models/composer_session";
import User from "#models/user";
import { findLiveSession, revokeUserSessions, touchSession } from "#services/composer/session_service";
import { hasPermission } from "#services/permissions";
import { maybeTenantId } from "#services/tenant_context";

/** The header the shop's editor BFF forwards the editor session token in. */
export const EDITOR_HEADER = "x-calibra-editor";

/**
 * Authenticates storefront Composer requests (`/api/v1/composer/*` except the handoff exchange)
 * with the editor session from `X-Calibra-Editor`, re-checked on EVERY request:
 *
 * 1. the session exists in THIS tenant (RLS + explicit filter), is not revoked, idle-expired or past
 *    its 8-hour cap → else 401 `E_COMPOSER_SESSION`;
 * 2. its user still exists, is an admin of this shop and holds `design_storefront` → else every
 *    session of that user is revoked (committed outside the rolled-back request) and 403;
 * 3. the idle expiry rolls (throttled).
 *
 * Kept off `ctx.auth` like `platformAuth`: the editor is not a bearer-token client. Every response
 * is `Cache-Control: no-store` (drafts never land in a cache).
 */
export default class ComposerSessionMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        ctx.response.header("Cache-Control", "no-store");
        const tenantId = maybeTenantId();
        const session = tenantId === null ? null : await findLiveSession(ctx.request.header(EDITOR_HEADER), tenantId);
        if (!session || tenantId === null) {
            throw new ComposerRuleException(
                "E_COMPOSER_SESSION",
                ctx.i18n.t("messages.errors.composer.session", {}, "Your editing session has ended."),
                401,
            );
        }
        const user = await User.find(session.userId);
        const allowed =
            user !== null &&
            !user.deletedAt &&
            user.role === "admin" &&
            BigInt(user.tenantId) === tenantId &&
            (await hasPermission(user, "design_storefront"));
        if (!allowed) {
            await revokeUserSessions(
                tenantId,
                session.userId,
                user && user.role === "admin" && !user.deletedAt ? "permission" : "user_disabled",
            );
            throw new ComposerRuleException(
                "E_COMPOSER_FORBIDDEN",
                ctx.i18n.t("messages.errors.composer.forbidden", {}, "You don't have permission to design this shop."),
                403,
            );
        }
        await touchSession(session);
        ctx.composer = { session, user };
        return next();
    }
}

declare module "@adonisjs/core/http" {
    interface HttpContext {
        composer?: { session: ComposerSession; user: User };
    }
}
