import type { HttpContext } from "@adonisjs/core/http";

import { type MemberRole, isMemberRole } from "#authz/roles";
import type { ActingMember } from "#services/oauth/grants";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";

/** The caller of a shop AI route as {@link ActingMember}, from the `staff` guard. */
export function actingMember(ctx: HttpContext): ActingMember {
    const guard = ctx.auth.use("staff");
    const user = guard.getUserOrFail();
    const role: MemberRole = isMemberRole(user.role) ? user.role : "staff";
    return {
        userId: Number(user.id),
        accountId: Number(guard.account!.id),
        role,
        accessTokenId: guard.accessToken ? String(guard.accessToken.identifier) : null,
    };
}

/** The request's shop as the notifiers name it. */
export async function currentShop(): Promise<{ tenantId: number; slug: string; name: string }> {
    const tenantId = Number(currentTenantId());
    const tenant = await resolveTenantByRef(String(tenantId));
    return { tenantId, slug: tenant ? String(tenant.slug) : "", name: tenant ? String(tenant.name) : "" };
}
