import type { AdminSchemas } from "@raayti/sdk";

/**
 * What the accept-invite page shows (`docs/multi-workspace.md` §5.2.6), decided from the token's
 * lookup and who is signed in. Pure, so every branch is unit tested; the page only renders it.
 */

export type InvitationLookup = AdminSchemas["schemas"]["InvitationLookup"];

/** `POST /staff/invitations/lookup`, reduced to what the page needs. */
export type LookupResult =
    | { kind: "live"; invitation: InvitationLookup }
    /** No token in the cookie, an unknown or revoked token, an archived shop (404). */
    | { kind: "notFound" }
    /** 410 `E_INVITATION_EXPIRED`. */
    | { kind: "expired" }
    /** 409 `E_INVITATION_ACCEPTED`. */
    | { kind: "accepted" };

/** The signed-in account as the session cookie knows it (`null` when signed out). */
export interface ArrivalSession {
    email: string | null;
}

export type Arrival =
    | { kind: "notFound" }
    | { kind: "expired" }
    | { kind: "accepted" }
    /** Signed out: sign in as the invited email when an account uses it, else create one here. */
    | { kind: "signedOut"; invitation: InvitationLookup; accountExists: boolean }
    /** Signed in with another email: the invitation stays usable for the right account. */
    | { kind: "mismatch"; invitation: InvitationLookup; signedInAs: string }
    /** Signed in with a phone-only account: accepting attaches and verifies the invited email. */
    | { kind: "attachEmail"; invitation: InvitationLookup }
    /** Signed in as the invited email: one tap joins. */
    | { kind: "ready"; invitation: InvitationLookup };

function sameEmail(a: string, b: string): boolean {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function arrivalFor(result: LookupResult, session: ArrivalSession | null): Arrival {
    if (result.kind !== "live") return { kind: result.kind };
    const invitation = result.invitation;
    if (session === null) return { kind: "signedOut", invitation, accountExists: invitation.account_exists };
    if (session.email === null || session.email.trim() === "") return { kind: "attachEmail", invitation };
    if (sameEmail(session.email, invitation.email)) return { kind: "ready", invitation };
    return { kind: "mismatch", invitation, signedInAs: session.email };
}

/** A lookup's error status and code as a {@link LookupResult}; anything unexpected rethrows. */
export function lookupFailure(status: number, code: string | null): LookupResult | null {
    if (status === 410 || code === "E_INVITATION_EXPIRED") return { kind: "expired" };
    if (status === 409 || code === "E_INVITATION_ACCEPTED") return { kind: "accepted" };
    if (status === 404 || status === 422) return { kind: "notFound" };
    return null;
}

/** An invitation token as the API issues it (32 random bytes, base64url). */
export const INVITATION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
