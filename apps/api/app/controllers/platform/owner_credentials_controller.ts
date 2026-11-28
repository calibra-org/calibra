import type { HttpContext } from "@adonisjs/core/http";

import { OwnerCredentialsService } from "#services/platform/owner_credentials_service";
import { resetOwnerCredentialsValidator } from "#validators/platform/tenant_validator";

/**
 * Owner hand-off actions on a shop (C8). `invite` emails a single-use set-password link (7-day TTL);
 * `resetCredentials` rotates the owner password, revokes their sessions, and returns the new secret
 * exactly once. Global control-plane routes on `postgres_admin`; guarded by `platformAuth`.
 */
export default class PlatformOwnerCredentialsController {
    async invite(ctx: HttpContext) {
        const result = await new OwnerCredentialsService().sendInvite(Number(ctx.params.id));
        return { data: result };
    }

    async resetCredentials(ctx: HttpContext) {
        await ctx.request.validateUsing(resetOwnerCredentialsValidator);
        const credentials = await new OwnerCredentialsService().resetCredentials(Number(ctx.params.id));
        return { data: credentials };
    }
}
