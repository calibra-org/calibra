import type { HttpContext } from "@adonisjs/core/http";

import { PlatformError } from "#exceptions/platform_error";
import { PlatformAudit } from "#services/platform/platform_audit";
import { ShopOwnersService } from "#services/platform/shop_owners_service";
import { addShopOwnerValidator } from "#validators/platform/tenant_validator";

/**
 * A shop's owners, from the console's shop page. Owners are the only admin accounts a shop has;
 * this is the only place they are added or removed (shop admins can't). Adding returns a one-time
 * password exactly once; removing the last owner is refused. Both are audited (never the secret).
 */
export default class PlatformShopOwnersController {
    /** `GET /api/v1/platform/tenants/:id/owners` — the shop's live owners, oldest first. */
    async index(ctx: HttpContext) {
        return { data: await new ShopOwnersService().list(Number(ctx.params.id)) };
    }

    /** `POST /api/v1/platform/tenants/:id/owners` — add an owner; returns the one-time credentials. */
    async store(ctx: HttpContext) {
        const { email, display_name } = await ctx.request.validateUsing(addShopOwnerValidator);
        const tenantId = Number(ctx.params.id);
        const result = await new ShopOwnersService().add(tenantId, { email, displayName: display_name ?? null });
        await PlatformAudit.record(ctx, {
            action: "tenant.owner_add",
            entityKind: "tenant",
            entityId: tenantId,
            tenantId,
            payload: { user_id: result.owner.id, email: result.owner.email },
        });
        ctx.response.status(201);
        return { data: result };
    }

    /** `DELETE /api/v1/platform/tenants/:id/owners/:userId` — delete an owner account (never the last one); echoes the removed owner. */
    async destroy(ctx: HttpContext) {
        const tenantId = Number(ctx.params.id);
        const userId = Number(ctx.params.userId);
        if (!Number.isSafeInteger(userId) || userId <= 0) throw new PlatformError(404, "E_OWNER_NOT_FOUND", "Owner not found");
        const removed = await new ShopOwnersService().remove(tenantId, userId);
        await PlatformAudit.record(ctx, {
            action: "tenant.owner_remove",
            entityKind: "tenant",
            entityId: tenantId,
            tenantId,
            payload: { user_id: removed.id, email: removed.email },
        });
        return { data: removed };
    }
}
