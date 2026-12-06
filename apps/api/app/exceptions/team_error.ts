import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

/**
 * Every refusal of a shop's team, its invitations and self-serve shop creation
 * (`docs/multi-workspace.md` §4.2, §5.1): the admin's `/admin/team/*` and `/admin/shop/close`, the
 * account-level `/staff/invitations/*`, `/staff/shops` and `/staff/auth/reauth`, and the console's
 * members and accounts routes. One class for all of them, because the same membership and
 * invitation services answer every caller.
 *
 * Self-handles to the shared `{ errors: [{ message, code, ...meta }] }` envelope. The message is read
 * from `messages.errors.team.<CODE>` in the request locale (Persian by default, with `meta` as the
 * interpolation values) and falls back to the English text given here.
 */
export class TeamError extends Exception {
    declare code: string;
    declare status: number;
    readonly meta: Record<string, unknown>;

    constructor(status: number, code: string, message: string, meta: Record<string, unknown> = {}) {
        super(message, { status, code });
        this.meta = meta;
    }

    async handle(error: this, ctx: HttpContext) {
        const key = `messages.errors.team.${error.code}`;
        const message = ctx.i18n?.hasMessage(key) ? ctx.i18n.t(key, error.meta) : error.message;
        return ctx.response.status(error.status).json({ errors: [{ message, code: error.code, ...error.meta }] });
    }

    /** Every team refusal is an expected answer; nothing to report. */
    report() {}
}

/** The refusals the team services raise, so each code has one wording and one status. */
export const TeamErrors = {
    memberNotFound: () => new TeamError(404, "E_MEMBER_NOT_FOUND", "This member was not found."),
    roleRequired: (required: "admin" | "owner") =>
        new TeamError(403, "E_ROLE_REQUIRED", "Your role in this shop cannot do this.", { required }),
    lastOwner: () => new TeamError(409, "E_LAST_OWNER", "A shop keeps at least one owner."),
    ownRole: () => new TeamError(409, "E_CANNOT_CHANGE_OWN_ROLE", "You cannot change your own role."),
    removeSelf: () => new TeamError(409, "E_CANNOT_REMOVE_SELF", "Use leave to remove yourself from the shop."),
    transferToSelf: () =>
        new TeamError(422, "E_TRANSFER_TO_SELF", "Choose another member to hand the shop to.", { field: "member_id" }),
    alreadyMember: () => new TeamError(409, "E_ALREADY_MEMBER", "This person is already a member of the shop."),
    invitationPending: (invitationId?: number) =>
        new TeamError(
            409,
            "E_INVITATION_PENDING",
            "An invitation to this email is already pending.",
            invitationId === undefined ? {} : { invitation_id: invitationId },
        ),
    invitationNotFound: () =>
        new TeamError(404, "E_INVITATION_NOT_FOUND", "This invitation was not found or is no longer valid."),
    invitationAccepted: () => new TeamError(409, "E_INVITATION_ACCEPTED", "This invitation was already accepted."),
    invitationExpired: () => new TeamError(410, "E_INVITATION_EXPIRED", "This invitation has expired."),
    emailMismatch: () => new TeamError(403, "E_INVITATION_EMAIL_MISMATCH", "This invitation was sent to another email address."),
    emailUnverified: () =>
        new TeamError(
            403,
            "E_EMAIL_VERIFICATION_REQUIRED",
            "Verify your email address first, or use the link in the invitation email.",
        ),
    accountExists: () =>
        new TeamError(409, "E_ACCOUNT_EXISTS", "An account already uses this email. Sign in to accept the invitation."),
    phoneRequired: () =>
        new TeamError(403, "E_PHONE_VERIFICATION_REQUIRED", "Verify your mobile number before you create a shop."),
    shopLimit: (used: number, max: number) =>
        new TeamError(422, "E_SHOP_LIMIT_REACHED", "This account already has the most shops it can open.", { used, max }),
    reauthRequired: () =>
        new TeamError(403, "E_REAUTH_REQUIRED", "Confirm it is you again to do this.", { field: "reauth_token" }),
    reauthFailed: () => new TeamError(422, "E_REAUTH_FAILED", "The password is incorrect.", { field: "password" }),
    reauthCodeInvalid: () => new TeamError(422, "E_REAUTH_CODE_INVALID", "The code is wrong or has expired.", { field: "code" }),
    reauthPhoneRequired: () =>
        new TeamError(
            422,
            "E_REAUTH_PHONE_REQUIRED",
            "This account has no verified mobile number. Confirm with your password instead.",
        ),
    reauthCodeUnavailable: () =>
        new TeamError(503, "E_REAUTH_CODE_UNAVAILABLE", "We cannot send a code right now. Try again later."),
    confirmMismatch: () =>
        new TeamError(422, "E_CONFIRM_MISMATCH", "Type the shop address to confirm.", { field: "confirm_slug" }),
    shopNotClosable: () => new TeamError(409, "E_INVALID_TRANSITION", "This shop cannot be closed in its current state."),
    accountNotFound: () => new TeamError(404, "E_ACCOUNT_NOT_FOUND", "This account was not found."),
    accountUnverified: () =>
        new TeamError(
            409,
            "E_ACCOUNT_UNVERIFIED",
            "An account with this email exists but has not verified it. Send an invitation instead.",
        ),
    accountDeactivated: () => new TeamError(409, "E_ACCOUNT_DEACTIVATED", "This account is deactivated."),
} as const;
