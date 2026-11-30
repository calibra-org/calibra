import type User from "#models/user";

/** What the owner check reads off a user row. */
export type OwnerSubject = Pick<User, "role" | "isShopOwner" | "deletedAt">;

/**
 * The single authorization fact for the shop admin: the user is a live owner of their shop. Every
 * admin account is an owner (`users.is_shop_owner` is pinned to `role = 'admin'` by a trigger and a
 * CHECK constraint), a shop may have several, and an owner can do everything in their shop. Which
 * shop is checked separately: `admin_middleware` and the editor session compare `tenant_id` with
 * the request's tenant.
 */
export function isShopOwner(user: OwnerSubject | null | undefined): boolean {
    return !!user && user.role === "admin" && user.isShopOwner === true && !user.deletedAt;
}
