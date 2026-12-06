import { InvitationSchema } from "#database/schema";

/** Why a pending invitation stopped being redeemable (`invitations_revoke_reason_check`). */
export const INVITATION_REVOKE_REASONS = [
    "revoked",
    "expired",
    "declined",
    "superseded",
    "inviter_removed",
    "inviter_demoted",
    "member_exists",
] as const;
export type InvitationRevokeReason = (typeof INVITATION_REVOKE_REASONS)[number];

/** Default lifetime of an invitation in hours (`INVITATION_TTL_HOURS`). */
export const DEFAULT_INVITATION_TTL_HOURS = 168;

/**
 * An invitation to join a shop's team (`docs/multi-workspace.md` §3.7). Tenant-scoped with FORCE RLS:
 * `start/tenant_scope` binds the model to the request transaction on admin requests. The global
 * `/staff/invitations/*` paths have no transaction and must pass `{ client: db.connection("postgres_admin") }`,
 * or they run as the runtime role with no tenant and see zero rows. Only the sha256 of the token is
 * stored.
 */
export default class Invitation extends InvitationSchema {
    static table = "invitations";

    /** Whether the invitation can still be accepted at `now` (not accepted, not revoked, not expired). */
    isRedeemable(now: Date = new Date()): boolean {
        return this.acceptedAt === null && this.revokedAt === null && this.expiresAt.toJSDate() > now;
    }
}
