import type { HttpContext } from "@adonisjs/core/http";

import { PlatformError } from "#exceptions/platform_error";
import { TeamErrors } from "#exceptions/team_error";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { recordAudit } from "#services/admin_audit_log_service";
import { ReauthService } from "#services/auth/reauth_service";
import { ShopMembers } from "#services/members/shop_members";
import { TenantLifecycleService } from "#services/platform/tenant_lifecycle_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";
import { closeShopValidator } from "#validators/team/team_validator";

/**
 * `POST /api/v1/admin/shop/close` (`docs/multi-workspace.md` §3.9, §4.2): an owner closes their own
 * shop. Owners only (`shop.close`), never through a console impersonation token, with the shop's slug
 * typed back (422 `E_CONFIRM_MISMATCH`, checked first so a typo does not spend the proof) and a fresh
 * `reauth_token`. The close is the console's archive (`TenantLifecycleService`): storefront off,
 * subscription cancelled, the lifecycle event naming the owner. Open invoices are left for the
 * operator (an owner cannot void what they owe). A closed shop still counts toward its creator's shop
 * cap for `ACCOUNT_SHOP_COOLDOWN_DAYS`.
 */
export default class AdminShopCloseController {
    async store(ctx: HttpContext) {
        const input = await ctx.request.validateUsing(closeShopValidator);
        const tenantId = Number(currentTenantId());
        const tenant = await resolveTenantByRef(String(tenantId));
        if (!tenant || input.confirm_slug.trim().toLowerCase() !== String(tenant.slug)) throw TeamErrors.confirmMismatch();

        const guard = ctx.auth.use("staff");
        const member = guard.getUserOrFail();
        const accountId = Number(guard.account!.id);
        await ReauthService.consume(
            input.reauth_token,
            accountId,
            guard.accessToken ? String(guard.accessToken.identifier) : null,
            "shop",
        );

        const reason = input.reason?.trim() || "Closed by the shop owner";
        try {
            await new TenantLifecycleService().transition(
                ctx,
                tenantId,
                {
                    action: "archive",
                    reasonCode: "client_request",
                    reason,
                    confirmSlug: input.confirm_slug,
                    voidOpenInvoices: false,
                },
                { kind: "owner", userId: Number(member.id), accountId },
            );
        } catch (error) {
            if (error instanceof PlatformError && error.code === "E_INVALID_TRANSITION") throw TeamErrors.shopNotClosable();
            throw error;
        }

        await recordAudit({
            ctx,
            actorUserId: Number(member.id),
            action: "shop.closed",
            entityKind: "tenant",
            entityId: tenantId,
            payload: { reason, slug: tenant.slug },
            trx: currentTrx(),
        });
        const members = await ShopMembers.members(tenantId, { client: currentTrx() });
        await invalidateAccountView(members.map((row) => row.accountId));
        return { data: { shop: { id: tenantId, slug: tenant.slug, status: "archived" } } };
    }
}
