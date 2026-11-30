import type { HttpContext } from "@adonisjs/core/http";

import User from "#models/user";
import { revokeUserSessions } from "#services/composer/session_service";
import { recordAuthEvent } from "#services/metrics/domain_metrics";

export default class LogoutController {
    /**
     * Revokes the bearer token used to authenticate this request. The guard already populated
     * `user.currentAccessToken` with the identifier, so a single delete is enough — no need to
     * re-derive it from the Authorization header. Signing a shop admin out also ends every
     * Composer editor session they hold on the shop, so an editor cookie left on a shared machine
     * stops working with the admin sign-out.
     */
    async handle(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const token = user.currentAccessToken;
        if (token) {
            await User.accessTokens.delete(user, token.identifier);
        }
        if (user.role === "admin") {
            await revokeUserSessions(user.tenantId, user.id, "logout");
        }
        recordAuthEvent("logout");
        return { message: "logged out" };
    }
}
