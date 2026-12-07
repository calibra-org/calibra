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

const ROLE_RANK: Record<MemberRole, number> = { owner: 0, admin: 1, staff: 2 };

interface IdentityLike {
    display_name: string | null;
    email: string | null;
    phone: string | null;
    account_id: number;
}

/**
 * What a row shows as the name and the line under it. The name is the display name, else the email,
 * else the phone; the second line carries whichever contact is not already the name, so a row never
 * repeats one address twice.
 */
export function memberIdentity(member: IdentityLike): { name: string; detail: string | null } {
    const display = member.display_name?.trim() || null;
    if (display !== null) {
        return { name: display, detail: member.email ?? member.phone };
    }
    if (member.email) return { name: member.email, detail: member.phone };
    return { name: member.phone ?? `#${member.account_id}`, detail: null };
}

/** Owners first, then admins, then staff; inside a role, alphabetical by the shown name. */
export function sortMembers<T extends MemberLike & IdentityLike>(members: readonly T[]): T[] {
    return [...members].sort(
        (a, b) => ROLE_RANK[a.role] - ROLE_RANK[b.role] || memberIdentity(a).name.localeCompare(memberIdentity(b).name, "fa"),
    );
}

/** How many members hold each role (the filter's counts). */
export function roleCounts(members: readonly MemberLike[]): Record<MemberRole | "all", number> {
    const counts = { all: members.length, owner: 0, admin: 0, staff: 0 };
    for (const member of members) counts[member.role] += 1;
    return counts;
}

/** Digits folded to ASCII and case dropped, so «۰۹۱۲» finds 0912 and "Team" finds team@. */
function fold(value: string): string {
    return value
        .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
        .toLowerCase()
        .trim();
}

/** The members matching a role filter and a free-text query over name, email and phone. */
export function filterMembers<T extends MemberLike & IdentityLike>(
    members: readonly T[],
    role: MemberRole | "all",
    query: string,
): T[] {
    const needle = fold(query);
    return members.filter((member) => {
        if (role !== "all" && member.role !== role) return false;
        if (needle === "") return true;
        return [member.display_name, member.email, member.phone].some((field) => field !== null && fold(field).includes(needle));
    });
}
