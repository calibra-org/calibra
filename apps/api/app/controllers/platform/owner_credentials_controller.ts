import type { HttpContext } from "@adonisjs/core/http";

import { OwnerCredentialsService } from "#services/platform/owner_credentials_service";
import { PlatformAudit } from "#services/platform/platform_audit";
import { resetOwnerCredentialsValidator } from "#validators/platform/tenant_validator";

/**
 * Owner hand-off actions on a shop (C8). `invite` emails a single-use set-password link (7-day TTL);
 * `resetCredentials` rotates the owner password, revokes their sessions, and returns the new secret
 * exactly once. Global control-plane routes on `postgres_admin`; guarded by `platformAuth`.
 */
export default class PlatformOwnerCredentialsController {
    async invite(ctx: HttpContext) {
        const tenantId = Number(ctx.params.id);
        const result = await new OwnerCredentialsService().sendInvite(tenantId);
        await PlatformAudit.record(ctx, {
            action: "tenant.owner_invite",
            entityKind: "tenant",
            entityId: tenantId,
            tenantId,
            payload: { sent: result.sent, expires_at: result.expires_at },
        });
        return { data: result };
    }

    async resetCredentials(ctx: HttpContext) {
        const { reason } = await ctx.request.validateUsing(resetOwnerCredentialsValidator);
        const tenantId = Number(ctx.params.id);
        const credentials = await new OwnerCredentialsService().resetCredentials(tenantId);
        /** Audit the who/why only — the new password never enters the payload. */
        await PlatformAudit.record(ctx, {
            action: "tenant.owner_reset_credentials",
            entityKind: "tenant",
            entityId: tenantId,
            tenantId,
            payload: { reason, login: credentials.login },
        });
        return { data: credentials };
    }
}
