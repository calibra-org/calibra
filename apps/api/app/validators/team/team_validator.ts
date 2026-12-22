import vine from "@vinejs/vine";

import { MEMBER_ROLES } from "#authz/roles";
import { REAUTH_PURPOSE_PATTERN } from "#services/auth/reauth_purpose";
import { SHOP_KINDS } from "#services/samples/sample_kinds";

/** New account passwords (the staff rule): 8–128 characters with at least one letter and one digit. */
const passwordRule = vine
    .string()
    .minLength(8)
    .maxLength(128)
    .regex(/^(?=.*[A-Za-z])(?=.*\d).+$/);

/** An invitation token: 32 random bytes as 43 base64url characters. */
const invitationToken = vine.string().regex(/^[A-Za-z0-9_-]{43}$/);

/**
 * A re-auth token from `POST /staff/auth/reauth` (`rat_` + 43 base64url characters). Optional at
 * validation: a missing proof is answered like a spent one (403 `E_REAUTH_REQUIRED`), so the UI
 * has one refusal to handle.
 */
const reauthToken = vine.string().maxLength(128).optional();

/** `POST /admin/team/invitations` and the console's invite: an email and a member role. */
export const inviteMemberValidator = vine.compile(
    vine.object({
        email: vine.string().trim().email().maxLength(254),
        role: vine.enum(MEMBER_ROLES),
    }),
);

/** `PATCH /admin/team/members/:id` and the console's role change. */
export const changeRoleValidator = vine.compile(
    vine.object({
        role: vine.enum(MEMBER_ROLES),
    }),
);

/** `POST /admin/team/transfer-ownership`: the member to hand the shop to and a fresh re-auth token. */
export const transferOwnershipValidator = vine.compile(
    vine.object({
        member_id: vine.number().withoutDecimals().positive(),
        reauth_token: reauthToken,
    }),
);

/** `POST /admin/shop/close`: the slug typed out, a fresh re-auth token and an optional reason. */
export const closeShopValidator = vine.compile(
    vine.object({
        confirm_slug: vine.string().trim().maxLength(64),
        reauth_token: reauthToken,
        reason: vine.string().trim().maxLength(500).nullable().optional(),
    }),
);

/**
 * `POST /staff/auth/reauth`: the account's current password, or the code `POST /staff/auth/reauth/code`
 * texted to its verified phone. One of the two is required; a code wins when both are sent.
 */
export const reauthValidator = vine.compile(
    vine.object({
        password: vine.string().minLength(1).maxLength(200).optional().requiredIfMissing("code"),
        code: vine.string().trim().minLength(4).maxLength(12).optional().requiredIfMissing("password"),
        /** Binds the proof to one decision (`docs/mcp.md` §7.3, `REAUTH_PURPOSE_PATTERN`). */
        purpose: vine.string().regex(REAUTH_PURPOSE_PATTERN).optional(),
    }),
);

/** `POST /staff/invitations/lookup` and `/accept`: the token travels in the body, never the URL. */
export const invitationTokenValidator = vine.compile(
    vine.object({
        token: invitationToken,
    }),
);

/**
 * `POST /staff/invitations/register-and-accept`. The email is never read from the client: it comes
 * from the invitation.
 */
export const registerAndAcceptValidator = vine.compile(
    vine.object({
        token: invitationToken,
        password: passwordRule,
        display_name: vine.string().trim().minLength(1).maxLength(120),
        locale: vine.enum(["fa", "en"]).optional(),
    }),
);

/** `POST /staff/shops`: the shop's name and address (the slug policy is applied by the service). */
export const createShopValidator = vine.compile(
    vine.object({
        name: vine.string().trim().minLength(2).maxLength(80),
        slug: vine.string().trim().minLength(1).maxLength(64),
        shop_kind: vine.enum(SHOP_KINDS).optional().nullable(),
        with_samples: vine.boolean().optional().nullable(),
    }),
);

/** `POST /platform/tenants/:id/members`: attach a verified account by email, or invite it. */
export const platformAddMemberValidator = vine.compile(
    vine.object({
        email: vine.string().trim().email().maxLength(254),
        role: vine.enum(MEMBER_ROLES),
        mode: vine.enum(["attach", "invite"]),
    }),
);

/** `PATCH /platform/accounts/:id`: the shop cap override (`null` = the default) and deactivation. */
export const platformUpdateAccountValidator = vine.compile(
    vine.object({
        max_shops: vine.number().withoutDecimals().range([0, 1000]).nullable().optional(),
        deactivated: vine.boolean().optional(),
    }),
);

/** `POST /platform/accounts/:id/reset-credentials`: why the operator rotates the password. */
export const platformResetAccountValidator = vine.compile(
    vine.object({
        reason: vine.string().trim().minLength(3).maxLength(500),
    }),
);
