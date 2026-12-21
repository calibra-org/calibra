"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { createContext, type ReactNode, useContext } from "react";

import { setActiveShop } from "#/lib/queries/api-client";

import { type Capability, type CapabilityMap, isAllowed, type MemberRole, refusalOf } from "./capabilities";

/** One shop of the switcher. */
export type ShopMembership = AdminSchemas["schemas"]["StaffMembership"];
/** The signed-in account (never the password or the cap). */
export type ShopAccount = AdminSchemas["schemas"]["StaffAccount"];

/**
 * Who is working in which shop, resolved server-side by `[shop]/(authenticated)/layout.tsx`
 * (`GET /admin/membership` + `GET /staff/me`), so role-gated UI renders right on the first paint.
 */
export interface ShopContextValue {
    /** The shop slug from the URL (`/<shop>/…`). */
    shop: string;
    shopName: string;
    membership: { id: number; role: MemberRole };
    capabilities: CapabilityMap;
    /** Every shop of the account, for the switcher. Only the pinned shop while impersonating. */
    memberships: ShopMembership[];
    account: ShopAccount;
    /** Invitations waiting for the account's verified email (switcher badge). */
    pendingInvitations: number;
    /** Shops the account created that count against its cap, and the cap. */
    shopsMeter: { used: number; max: number };
    /** The console operator behind an impersonation, else `null`. */
    impersonatedBy: number | null;
    /** The shop's plan name, attached to a support ticket's context (`docs/support.md` §2 step 8). */
    planName?: string | null;
}

const ShopContext = createContext<ShopContextValue | null>(null);

/**
 * Provides the shop to everything under the shop shell. It also sets the API client's active shop
 * synchronously, before any child renders, so the first `apiGet` of a page already targets
 * `/api/admin/<shop>/…`. Mutations never rely on that module value: they capture the shop when
 * their hook renders (`useShopSlug()`).
 */
export function ShopProvider({ value, children }: { value: ShopContextValue; children: ReactNode }) {
    setActiveShop(value.shop);
    return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

/** The current shop context; throws outside the shop shell (a programming error). */
export function useShop(): ShopContextValue {
    const value = useContext(ShopContext);
    if (value === null) throw new Error("useShop() used outside a ShopProvider");
    return value;
}

/** The current shop context, or `null` on account-level pages. */
export function useShopOptional(): ShopContextValue | null {
    return useContext(ShopContext);
}

/** The current shop slug. Mutation hooks read it at render so a late flush still hits its shop. */
export function useShopSlug(): string {
    return useShop().shop;
}

/** The current shop slug, or `null` outside the shop shell. */
export function useShopSlugOptional(): string | null {
    return useContext(ShopContext)?.shop ?? null;
}

/** Whether the caller's role holds `capability` in this shop. `false` outside a shop. */
export function useCan(capability: Capability): boolean {
    return isAllowed(useContext(ShopContext)?.capabilities, capability);
}

/** The role a refused capability needs (for the disabled-with-reason copy), or `null` when allowed. */
export function useRefusal(capability: Capability): MemberRole | null {
    return refusalOf(useContext(ShopContext)?.capabilities, capability);
}
