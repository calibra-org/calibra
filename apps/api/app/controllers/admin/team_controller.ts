import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { MEMBER_ROLES, type MemberRole } from "#authz/roles";
import { TeamErrors } from "#exceptions/team_error";
import { ReauthService } from "#services/auth/reauth_service";
import { avatarUrls } from "#services/avatar_storage";
import { InvitationService } from "#services/members/invitation_service";
import { MembershipService } from "#services/members/membership_service";
import type { TeamScope } from "#services/members/team_actor";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { changeRoleValidator, inviteMemberValidator, transferOwnershipValidator } from "#validators/team/team_validator";

interface MemberRow {
    id: number | string;
    account_id: number | string;
    role: string;
    display_name: string | null;
    email: string | null;
    phone: string | null;
    avatar: unknown;
    last_login_at: Date | string | null;
    created_at: Date | string;
}

function iso(value: Date | string | null): string | null {
    if (value === null) return null;
    return (value instanceof Date ? DateTime.fromJSDate(value) : DateTime.fromISO(String(value))).toUTC().toISO();
}

/** A route id param as a positive integer, else the not-found the route would answer. */
function idParam(ctx: HttpContext, notFound: () => Error): number {
    const id = Number(ctx.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw notFound();
    return id;
}

/** The team write's scope: the request's RLS transaction, this shop, the signed-in membership. */
function scopeOf(ctx: HttpContext): TeamScope & { actor: { kind: "member"; userId: number } } {
    return {
        client: currentTrx(),
        tenantId: Number(currentTenantId()),
        actor: { kind: "member", userId: Number(ctx.auth.getUserOrFail().id) },
        ctx,
    };
}

/** The `TeamMember` shape of one row. */
function memberObject(row: MemberRow, selfId: number) {
    return {
        id: Number(row.id),
        account_id: Number(row.account_id),
        role: row.role as MemberRole,
        display_name: row.display_name,
        email: row.email,
        phone: row.phone,
        avatar: avatarUrls(row.avatar),
        last_login_at: iso(row.last_login_at),
        joined_at: iso(row.created_at)!,
        is_you: Number(row.id) === selfId,
    };
}

/** The shop's live members on the request transaction, with their account's public columns. */
async function memberRows(scope: TeamScope, onlyId?: number): Promise<MemberRow[]> {
    const query = scope.client
        .from("users as u")
        .join("accounts as a", "a.id", "u.account_id")
        .where("u.tenant_id", String(scope.tenantId))
        .whereIn("u.role", MEMBER_ROLES as unknown as string[])
        .whereNull("u.deleted_at")
        .orderByRaw("CASE u.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.id")
        .select(
            "u.id",
            "u.account_id",
            "u.role",
            scope.client.raw("coalesce(nullif(trim(u.display_name), ''), a.display_name) as display_name"),
            "a.email",
            "a.phone",
            "a.avatar",
            "u.last_login_at",
            "u.created_at",
        );
    if (onlyId !== undefined) query.where("u.id", onlyId);
    return (await query) as MemberRow[];
}

/**
 * A shop's team from its own admin (`docs/multi-workspace.md` §4.2, §5.1): members and pending
 * invitations, inviting, resending and revoking, role changes, removal, leaving and handing the shop
 * to another member. The rules (who may touch whom, the last owner, no change of one's own role)
 * live in `MembershipService` / `InvitationService`, which run on this request's transaction under
 * the shop's membership lock. Every route refuses a console impersonation token (403
 * `E_IMPERSONATION_SCOPE`), since a team change would outlive the 30-minute grant.
 */
export default class AdminTeamController {
    /** `GET /api/v1/admin/team/members` — owners first, then admins and staff. */
    async members(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        const scope = scopeOf(ctx);
        const rows = await memberRows(scope);
        return { data: rows.map((row) => memberObject(row, scope.actor.userId)) };
    }

    /** `GET /api/v1/admin/team/invitations` — pending invitations, expired ones flagged until the sweep. */
    async invitations(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        return { data: await InvitationService.list(currentTrx(), Number(currentTenantId())) };
    }

    /** `POST /api/v1/admin/team/invitations` — invite by email; the mail goes after commit. */
    async invite(ctx: HttpContext) {
        const { email, role } = await ctx.request.validateUsing(inviteMemberValidator);
        const invitation = await InvitationService.invite(scopeOf(ctx), { email, role, locale: ctx.i18n.locale });
        ctx.response.status(201);
        return { data: invitation };
    }

    /** `POST /api/v1/admin/team/invitations/:id/resend` — a fresh token and expiry. */
    async resend(ctx: HttpContext) {
        const id = idParam(ctx, TeamErrors.invitationNotFound);
        return { data: await InvitationService.resend(scopeOf(ctx), id, ctx.i18n.locale) };
    }

    /** `DELETE /api/v1/admin/team/invitations/:id` — withdraw a pending invitation. */
    async revokeInvitation(ctx: HttpContext) {
        const id = idParam(ctx, TeamErrors.invitationNotFound);
        await InvitationService.revoke(scopeOf(ctx), id);
        return ctx.response.noContent();
    }

    /** `PATCH /api/v1/admin/team/members/:id` — change a role; the same role is a no-op (`changed: false`). */
    async changeRole(ctx: HttpContext) {
        const id = idParam(ctx, TeamErrors.memberNotFound);
        const { role } = await ctx.request.validateUsing(changeRoleValidator);
        const scope = scopeOf(ctx);
        const { changed } = await MembershipService.changeRole(scope, id, role);
        const [row] = await memberRows(scope, id);
        return { data: { member: memberObject(row, scope.actor.userId), changed } };
    }

    /** `DELETE /api/v1/admin/team/members/:id` — remove a member (soft); editor sessions end with it. */
    async remove(ctx: HttpContext) {
        const id = idParam(ctx, TeamErrors.memberNotFound);
        await MembershipService.remove(scopeOf(ctx), id);
        return ctx.response.noContent();
    }

    /** `POST /api/v1/admin/team/leave` — the signed-in member leaves this shop (never the last owner). */
    async leave(ctx: HttpContext) {
        await MembershipService.leave(scopeOf(ctx));
        return ctx.response.noContent();
    }

    /**
     * `POST /api/v1/admin/team/transfer-ownership` — owners only, with a fresh single-use
     * `reauth_token` from `POST /staff/auth/reauth`: the member becomes an owner and the caller an
     * admin, in one locked transaction.
     */
    async transferOwnership(ctx: HttpContext) {
        const { member_id: memberId, reauth_token: reauthToken } = await ctx.request.validateUsing(transferOwnershipValidator);
        const guard = ctx.auth.use("staff");
        const user = guard.getUserOrFail();
        await ReauthService.consume(
            reauthToken,
            Number(user.accountId),
            guard.accessToken ? String(guard.accessToken.identifier) : null,
            "team",
        );
        const scope = scopeOf(ctx);
        await MembershipService.transferOwnership(scope, memberId);
        const rows = await memberRows(scope);
        return { data: rows.map((row) => memberObject(row, scope.actor.userId)) };
    }
}
