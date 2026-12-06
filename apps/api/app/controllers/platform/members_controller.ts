import type { HttpContext } from "@adonisjs/core/http";

import { TeamErrors } from "#exceptions/team_error";
import { PlatformShopMembersService } from "#services/platform/shop_members_service";
import { changeRoleValidator, platformAddMemberValidator } from "#validators/team/team_validator";

/** A positive integer route param, else the 404 `notFound` answers. */
function intParam(value: unknown, notFound: () => Error): number {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) throw notFound();
    return id;
}

/**
 * Console → Shop → Members (`docs/multi-workspace.md` §5.1). Thin: the rules live in
 * `PlatformShopMembersService`, which acts with owner authority through the shop's own team services.
 * Guarded by `platformAuth`.
 */
export default class PlatformMembersController {
    /** `GET /api/v1/platform/tenants/:id/members` — members and pending invitations. */
    async index(ctx: HttpContext) {
        const { members, invitations } = await PlatformShopMembersService.list(Number(ctx.params.id));
        return { data: members, meta: { invitations } };
    }

    /** `POST /api/v1/platform/tenants/:id/members` — attach a verified account, or invite by email. */
    async store(ctx: HttpContext) {
        const input = await ctx.request.validateUsing(platformAddMemberValidator);
        const result = await PlatformShopMembersService.add(ctx, Number(ctx.params.id), input);
        ctx.response.status(201);
        return { data: result };
    }

    /** `PATCH /api/v1/platform/tenants/:id/members/:userId` — change a role (same role = no-op). */
    async update(ctx: HttpContext) {
        const userId = intParam(ctx.params.userId, TeamErrors.memberNotFound);
        const { role } = await ctx.request.validateUsing(changeRoleValidator);
        return { data: await PlatformShopMembersService.changeRole(ctx, Number(ctx.params.id), userId, role) };
    }

    /** `DELETE /api/v1/platform/tenants/:id/members/:userId` — remove (soft; never the last owner). */
    async destroy(ctx: HttpContext) {
        const userId = intParam(ctx.params.userId, TeamErrors.memberNotFound);
        await PlatformShopMembersService.remove(ctx, Number(ctx.params.id), userId);
        return ctx.response.noContent();
    }

    /** `POST /api/v1/platform/tenants/:id/invitations/:invitationId/resend`. */
    async resendInvitation(ctx: HttpContext) {
        const invitationId = intParam(ctx.params.invitationId, TeamErrors.invitationNotFound);
        return { data: await PlatformShopMembersService.resendInvitation(ctx, Number(ctx.params.id), invitationId) };
    }

    /** `DELETE /api/v1/platform/tenants/:id/invitations/:invitationId`. */
    async revokeInvitation(ctx: HttpContext) {
        const invitationId = intParam(ctx.params.invitationId, TeamErrors.invitationNotFound);
        await PlatformShopMembersService.revokeInvitation(ctx, Number(ctx.params.id), invitationId);
        return ctx.response.noContent();
    }
}
