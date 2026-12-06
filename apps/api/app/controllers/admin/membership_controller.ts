import type { HttpContext } from "@adonisjs/core/http";

import { capabilitiesFor } from "#authz/capabilities";
import { impersonatorOf } from "#services/auth/impersonation";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";
import { staffAccountObject } from "#transformers/staff_account_transformer";

/**
 * `GET /api/v1/admin/membership` (`docs/multi-workspace.md` §4.2): who the caller is in THIS shop —
 * the membership and its role, the account, the shop, and every capability of the matrix with the
 * role a refused one needs. The admin gates its UI on this only, so it cannot drift from the API.
 * Any member may read it; a non-member never gets here (the guard's shared 404).
 */
export default class AdminMembershipController {
    async show(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        const guard = ctx.auth.use("staff");
        const membership = guard.getUserOrFail();
        const tenant = await resolveTenantByRef(String(currentTenantId()));
        return {
            data: {
                membership: { id: Number(membership.id), role: membership.role },
                account: staffAccountObject(guard.account!),
                shop: {
                    id: Number(tenant?.id ?? currentTenantId()),
                    slug: tenant?.slug ?? "",
                    name: tenant?.name ?? "",
                    status: tenant?.status ?? "active",
                },
                capabilities: capabilitiesFor(membership.role),
                impersonated_by: impersonatorOf(membership.currentAccessToken),
            },
        };
    }
}
