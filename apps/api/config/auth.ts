import { defineConfig } from "@adonisjs/auth";
import { tokensGuard, tokensUserProvider } from "@adonisjs/auth/access_tokens";
import type { Authenticators, GuardConfigProvider, InferAuthEvents, InferAuthenticators } from "@adonisjs/auth/types";
import type { HttpContext } from "@adonisjs/core/http";

import type { StaffGuard } from "#auth/staff_guard";

/**
 * The `staff` guard, imported lazily: config files load before the app boots, and the guard pulls in
 * models and services.
 */
function staffGuard(): GuardConfigProvider<(ctx: HttpContext) => StaffGuard> {
    return {
        async resolver() {
            const { StaffGuard: Guard } = await import("#auth/staff_guard");
            return (ctx: HttpContext) => new Guard(ctx);
        },
    };
}

/**
 * Auth configuration.
 *
 * - `api` (default): shoppers. Opaque `oat_` tokens on tenant-scoped `users` rows with
 *   `role = 'customer'`, minted by the storefront auth routes (`/api/v1/auth/*`). Token lifetime is
 *   set per token (`User.accessTokens.create(user, abilities, { expiresIn })`, 30 days by default).
 * - `staff`: shop admins (`docs/multi-workspace.md` §2.3). A global account token (`act_`) that
 *   resolves the caller's membership in the request's shop on every request. Its user type is the
 *   membership `User`, so `ctx.auth.user` stays `User` everywhere. Every `/api/v1/admin/*` route and
 *   the Transmit routes mount it.
 *
 * Platform operators use the standalone `platformAuth` middleware and account-level staff routes
 * (`/api/v1/staff/*`) the `accountAuth` middleware; neither is a guard, so neither widens
 * `ctx.auth.user`.
 */
const authConfig = defineConfig({
    default: "api",
    guards: {
        api: tokensGuard({
            provider: tokensUserProvider({
                tokens: "accessTokens",
                model: () => import("#models/user"),
            }),
        }),
        staff: staffGuard(),
    },
});

export default authConfig;

declare module "@adonisjs/auth/types" {
    export interface Authenticators extends InferAuthenticators<typeof authConfig> {}
}
declare module "@adonisjs/core/types" {
    interface EventsList extends InferAuthEvents<Authenticators> {}
}
