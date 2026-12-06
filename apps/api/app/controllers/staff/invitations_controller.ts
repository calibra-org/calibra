import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";

import { issueStaffSession } from "#controllers/staff/session_controller";
import { TeamErrors } from "#exceptions/team_error";
import Account from "#models/account";
import { InvitationService } from "#services/members/invitation_service";
import { invitationTokenValidator, registerAndAcceptValidator } from "#validators/team/team_validator";

/** An invitation id route param as a positive integer, else the 404 the route answers. */
function invitationId(ctx: HttpContext): number {
    const id = Number(ctx.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw TeamErrors.invitationNotFound();
    return id;
}

/** The signed-in account re-read on `postgres_admin` (the middleware's copy may predate a verification). */
async function freshAccount(ctx: HttpContext): Promise<Account> {
    return Account.query({ client: db.connection("postgres_admin") })
        .where("id", String(ctx.account!.id))
        .firstOrFail();
}

/**
 * The invitee's side of team invitations (`docs/multi-workspace.md` §4.2, §5.1), tenant-less on
 * `/api/v1/staff/*`. The token travels in the body, never the URL, and is never echoed. Accepting
 * re-checks everything under the shop's membership lock (`InvitationService`): the invitation is
 * live, the shop is open, and the inviter may still grant the role.
 */
export default class StaffInvitationsController {
    /**
     * `GET /api/v1/staff/invitations` — invitations addressed to the account's verified email
     * (`meta.email_unverified` and an empty list while it is unverified).
     */
    async index(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        const pending = await InvitationService.pendingFor(await freshAccount(ctx));
        return { data: pending ?? [], meta: { email_unverified: pending === null } };
    }

    /** `POST /api/v1/staff/invitations/lookup { token }` — public: what the link invites to. */
    async lookup(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const { token } = await ctx.request.validateUsing(invitationTokenValidator);
        return { data: await InvitationService.lookup(token) };
    }

    /** `POST /api/v1/staff/invitations/accept { token }` — the signed-in account joins the shop. */
    async accept(ctx: HttpContext) {
        const { token } = await ctx.request.validateUsing(invitationTokenValidator);
        return { data: await InvitationService.accept(token, Number(ctx.account!.id)) };
    }

    /** `POST /api/v1/staff/invitations/:id/accept` — from the shops picker (verified matching email). */
    async acceptById(ctx: HttpContext) {
        const id = invitationId(ctx);
        return { data: await InvitationService.acceptById(id, await freshAccount(ctx)) };
    }

    /** `POST /api/v1/staff/invitations/:id/decline` — the invitee says no. */
    async decline(ctx: HttpContext) {
        const id = invitationId(ctx);
        await InvitationService.decline(id, await freshAccount(ctx));
        return ctx.response.noContent();
    }

    /**
     * `POST /api/v1/staff/invitations/register-and-accept` — public: a new account for the invited
     * email (taken from the invitation, verified by the link), then the membership, then a session
     * (`StaffSession` + `invitation`).
     */
    async registerAndAccept(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const input = await ctx.request.validateUsing(registerAndAcceptValidator);
        const { accountId, ...accepted } = await InvitationService.registerAndAccept(input.token, {
            password: input.password,
            displayName: input.display_name,
            locale: input.locale ?? ctx.i18n.locale,
        });
        const account = await Account.query({ client: db.connection("postgres_admin") })
            .where("id", String(accountId))
            .firstOrFail();
        ctx.response.status(201);
        return issueStaffSession(account, { invitation: accepted });
    }
}
