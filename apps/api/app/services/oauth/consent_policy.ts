import type { MemberRole } from "#authz/roles";
import { type AiError, AiErrors } from "#exceptions/ai_error";
import type { GrantAccess } from "#services/ai/grant_types";
import type { AiPolicyValues } from "#services/ai/policy_defaults";

/**
 * What a member may grant an app in one shop (`docs/mcp.md` §4.1.6, §4.2): the consent read shows
 * it per shop, and the approve endpoint and personal tokens recompute it and refuse anything above.
 *
 * `none` when the shop turned AI off, when staff mode is `off` for a staff member, or when the app is
 * unverified and the shop's `unverified_clients` setting excludes the member's role. Otherwise the
 * lowest of: what the app asked for, the staff mode (staff only), and `read` (unverified app, staff).
 */

export type ConsentAccess = "none" | GrantAccess;

export interface ConsentSubject {
    policy: Pick<AiPolicyValues, "enabled" | "staffMode" | "unverifiedClients">;
    role: MemberRole;
    /** `true` for a verified client and for a personal token (no app to doubt). */
    verified: boolean;
    requested: GrantAccess;
}

const RANK: Readonly<Record<ConsentAccess, number>> = { none: 0, read: 1, read_write: 2 };

function lowest(...values: ConsentAccess[]): ConsentAccess {
    return values.reduce((low, value) => (RANK[value] < RANK[low] ? value : low));
}

function unverifiedAllowed(mode: AiPolicyValues["unverifiedClients"], role: MemberRole): boolean {
    if (mode === "all") return true;
    if (mode === "owners_admins") return role !== "staff";
    return false;
}

/** The most access the member may grant (see the module doc). */
export function maxConsentAccess(subject: ConsentSubject): ConsentAccess {
    const { policy, role, verified, requested } = subject;
    if (!policy.enabled) return "none";
    if (role === "staff" && policy.staffMode === "off") return "none";
    if (!verified && !unverifiedAllowed(policy.unverifiedClients, role)) return "none";
    const caps: ConsentAccess[] = [requested];
    if (role === "staff") caps.push(policy.staffMode === "read_write" ? "read_write" : "read");
    if (!verified && role === "staff") caps.push("read");
    return lowest(...caps);
}

/** Whether choosing read-write needs a fresh purpose-bound re-auth: an unverified app (§4.1.6). */
export function reauthForReadWrite(subject: ConsentSubject): boolean {
    return !subject.verified && maxConsentAccess(subject) === "read_write";
}

/**
 * The refusal for choosing `access`, or `null` when it is allowed, with the most specific code
 * (§4.2): `E_AI_DISABLED`, `E_AI_STAFF_ACCESS`, `E_AI_UNVERIFIED_CLIENT`, `E_AI_ACCESS_ABOVE_REQUEST`.
 */
export function consentRefusal(subject: ConsentSubject, access: GrantAccess): AiError | null {
    const { policy, role, verified, requested } = subject;
    if (!policy.enabled) return AiErrors.disabled();
    if (role === "staff" && policy.staffMode === "off") return AiErrors.staffAccess();
    if (!verified && !unverifiedAllowed(policy.unverifiedClients, role)) return AiErrors.unverifiedClient();
    if (access === "read") return null;
    if (requested === "read") return AiErrors.accessAboveRequest();
    if (role === "staff" && policy.staffMode !== "read_write") return AiErrors.staffAccess();
    if (role === "staff" && !verified) return AiErrors.unverifiedClient();
    return null;
}

/** The OAuth scope string of an access level. */
export function scopeFor(access: GrantAccess): string {
    return access === "read_write" ? "shop:read shop:write" : "shop:read";
}

/** The access an authorization request asks for: read-write when `shop:write` is in `scope`. */
export function requestedAccessFromScope(scope: unknown): GrantAccess {
    if (typeof scope !== "string") return "read";
    return scope.split(/\s+/).includes("shop:write") ? "read_write" : "read";
}
