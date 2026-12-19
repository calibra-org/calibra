/** The parts of a team member a label is made from (`TeamMember`, a list row's author). */
export interface MemberLike {
    id: number;
    display_name: string | null;
    email: string | null;
    phone: string | null;
}

/**
 * How a member is named in a picker, a list or an author row: their display name; without one, the
 * part of their email before the `@` (a full address is never the primary label); then their phone;
 * then `#id`.
 */
export function memberLabel(member: MemberLike): string {
    const name = member.display_name?.trim() ?? "";
    if (name !== "" && !name.includes("@")) return name;
    const local = (member.email ?? (name.includes("@") ? name : "")).split("@")[0]?.trim() ?? "";
    if (local !== "") return local;
    const phone = member.phone?.trim() ?? "";
    if (phone !== "") return phone;
    return `#${member.id}`;
}

/** The muted second line under a member's name: their email, else their phone (`undefined` for neither). */
export function memberContact(member: MemberLike): string | undefined {
    return member.email?.trim() || member.phone?.trim() || undefined;
}
