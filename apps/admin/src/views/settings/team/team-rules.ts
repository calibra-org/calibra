import { type CapabilityMap, isAllowed, type MemberRole } from "#/lib/shop/capabilities";

/**
 * What the team page lets the caller do with each row (`docs/multi-workspace.md` §4.2), as
 * disable-with-reason gates: a control is never hidden from someone who can see the row, it is
 * disabled with the reason. The API re-checks every rule; these only spare a refused request.
 * Pure, so every branch is unit tested.
 */

/** Why a control is off. Each is a key under `Team.reasons`. */
export type TeamReason = "self" | "ownersOnly" | "lastOwner" | "useLeave";

export interface Gate {
    allowed: boolean;
    reason: TeamReason | null;
}

const ALLOW: Gate = { allowed: true, reason: null };
const deny = (reason: TeamReason): Gate => ({ allowed: false, reason });

interface MemberLike {
    role: MemberRole;
    is_you: boolean;
}

/** The roles the caller may grant: `owner` only with `owners.manage`. */
export function grantableRoles(capabilities: CapabilityMap): MemberRole[] {
    return isAllowed(capabilities, "owners.manage") ? ["owner", "admin", "staff"] : ["admin", "staff"];
}

/** Changing a member's role: never your own, an owner only by an owner, never the last owner. */
export function roleGate(member: MemberLike, capabilities: CapabilityMap, ownerCount: number): Gate {
    if (member.is_you) return deny("self");
    if (member.role === "owner" && !isAllowed(capabilities, "owners.manage")) return deny("ownersOnly");
    if (member.role === "owner" && ownerCount <= 1) return deny("lastOwner");
    return ALLOW;
}

/** Removing a member: yourself through "Leave", an owner only by an owner, never the last owner. */
export function removeGate(member: MemberLike, capabilities: CapabilityMap, ownerCount: number): Gate {
    if (member.is_you) return deny("useLeave");
    if (member.role === "owner" && !isAllowed(capabilities, "owners.manage")) return deny("ownersOnly");
    if (member.role === "owner" && ownerCount <= 1) return deny("lastOwner");
    return ALLOW;
}

/** Leaving the shop: anyone but the last owner (who transfers ownership or closes the shop instead). */
export function leaveGate(myRole: MemberRole, ownerCount: number): Gate {
    if (myRole === "owner" && ownerCount <= 1) return deny("lastOwner");
    return ALLOW;
}

/** The members an owner may hand the shop to: everyone but themselves. */
export function transferCandidates<T extends MemberLike & { id: number }>(members: readonly T[]): T[] {
    return members.filter((member) => !member.is_you);
}

/** How many owners the shop has (the last-owner rule). */
export function ownerCount(members: readonly MemberLike[]): number {
    return members.filter((member) => member.role === "owner").length;
}
