/**
 * The membership roles of a shop's staff (`docs/multi-workspace.md` §4.1). A `users` row with one of
 * these roles is a **membership**: it links a global `accounts` row to one shop and carries no
 * credentials. `customer` rows are shoppers and never hold a member role.
 *
 * - `owner`: everything, including billing, closing the shop and ownership transfer. Every shop keeps
 *   at least one live owner.
 * - `admin`: everything day to day, including team management for non-owners.
 * - `staff`: catalog, orders, customers and content, without settings, design or team.
 */
export const MEMBER_ROLES = ["owner", "admin", "staff"] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

/** Every value `users.role` may hold (the `users_role_check` CHECK). */
export const USER_ROLES = ["customer", ...MEMBER_ROLES] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Rank used by {@link atLeast}: a higher rank can do everything a lower one can. */
export const ROLE_RANK: Readonly<Record<MemberRole, number>> = { staff: 1, admin: 2, owner: 3 };

/** Whether a `users.role` value is a staff membership role (not a shopper). */
export function isMemberRole(role: string | null | undefined): role is MemberRole {
    return role === "owner" || role === "admin" || role === "staff";
}

/** Whether `role` is a member role ranked at or above `min`. A shopper or unknown role is never. */
export function atLeast(role: string | null | undefined, min: MemberRole): boolean {
    return isMemberRole(role) && ROLE_RANK[role] >= ROLE_RANK[min];
}

/** What {@link isLiveMember} reads off a `users` row. */
export interface MemberSubject {
    role: string;
    deletedAt?: unknown;
}

/** A membership that has not been removed (`deleted_at` unset), at or above `min` (default `staff`). */
export function isLiveMember(user: MemberSubject | null | undefined, min: MemberRole = "staff"): boolean {
    return !!user && atLeast(user.role, min) && !user.deletedAt;
}
