"use client";

import { createContext, type ReactNode, useContext } from "react";

/**
 * What the signed-in admin may do beyond plain admin access (`/auth/me`, read once per render by
 * the authenticated layout): whether they own the shop and which staff permissions they hold. The
 * UI only hides what the API would refuse anyway; every endpoint re-checks.
 */
export interface AdminAccess {
    isShopOwner: boolean;
    permissions: readonly string[];
}

const AccessContext = createContext<AdminAccess>({ isShopOwner: false, permissions: [] });

export function AdminAccessProvider({ value, children }: { value: AdminAccess; children: ReactNode }) {
    return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}

export function useAdminAccess(): AdminAccess {
    return useContext(AccessContext);
}

/** Whether the signed-in admin may open the storefront Composer ("Customize shop"). */
export function useCanDesign(): boolean {
    const access = useAdminAccess();
    return access.isShopOwner || access.permissions.includes("design_storefront");
}
