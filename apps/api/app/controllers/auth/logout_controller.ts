import type { HttpContext } from "@adonisjs/core/http";

import User from "#models/user";
import { recordAuthEvent } from "#services/metrics/domain_metrics";

export default class LogoutController {
    /**
     * Revokes the bearer token used to authenticate this request. The guard already populated
     * `user.currentAccessToken` with the identifier, so a single delete is enough — no need to
     * re-derive it from the Authorization header. Shoppers only: staff sign out of their global
     * account (`/api/v1/staff/auth/logout`), which also ends their Composer editor sessions.
     */
    async handle(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const token = user.currentAccessToken;
        if (token) {
            await User.accessTokens.delete(user, token.identifier);
        }
        recordAuthEvent("logout");
        return { message: "logged out" };
    }
}
