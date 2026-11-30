import type User from "#models/user";
import UserPermission from "#models/user_permission";

/**
 * The shop-staff permission registry — the smallest shape that slots into a future role system.
 * The shop owner (`users.is_shop_owner`) holds every permission; other admins hold the ones granted
 * in `user_permissions`. Customers hold none.
 */
export const PERMISSIONS = ["design_storefront"] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: unknown): value is Permission {
    return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

/** What the permission check reads off a user row. */
export type PermissionSubject = Pick<User, "id" | "role" | "deletedAt" | "isShopOwner" | "tenantId">;

/** Every permission `user` holds in their shop (the request's tenant). */
export async function permissionsOf(user: PermissionSubject): Promise<Permission[]> {
    if (user.role !== "admin" || user.deletedAt) return [];
    if (user.isShopOwner) return [...PERMISSIONS];
    const rows = await UserPermission.query().where("user_id", String(user.id)).where("tenant_id", String(user.tenantId));
    return PERMISSIONS.filter((permission) => rows.some((row) => row.permission === permission));
}

/** Whether `user` holds `permission`. */
export async function hasPermission(user: PermissionSubject, permission: Permission): Promise<boolean> {
    return (await permissionsOf(user)).includes(permission);
}
