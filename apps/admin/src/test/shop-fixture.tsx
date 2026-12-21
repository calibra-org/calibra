import type { ReactNode } from "react";

import type { Capability, CapabilityMap, MemberRole } from "#/lib/shop/capabilities";
import { ShopProvider, type ShopContextValue } from "#/lib/shop/shop-context";

/** The shop every component test renders in unless it asks for another (`aurora`, owner). */
export const TEST_SHOP = "aurora";

/**
 * A capability map granting everything except `refused` (each refusal names `required`, `owner` by
 * default). The real matrix lives in the API; tests state only the gate they exercise.
 */
export function testCapabilities(refused: readonly Capability[] = [], required: MemberRole = "owner"): CapabilityMap {
    const grants: Record<string, { allowed: boolean; required?: MemberRole }> = {};
    for (const capability of ALL_CAPABILITIES)
        grants[capability] = refused.includes(capability) ? { allowed: false, required } : { allowed: true };
    return grants;
}

const ALL_CAPABILITIES: readonly Capability[] = [
    "analytics.view",
    "catalog.manage",
    "orders.manage",
    "sales_invoices.manage",
    "customers.manage",
    "customers.impersonate",
    "marketing.manage",
    "content.manage",
    "posts.publish",
    "design.manage",
    "settings.view",
    "settings.manage",
    "payments.manage",
    "team.manage",
    "owners.manage",
    "billing.view",
    "billing.manage",
    "domains.manage",
    "shop.close",
    "ownership.transfer",
    "profile.self",
    "ai.connect",
    "ai.manage",
    "ai.policy",
    "support.use",
    "support.view_all",
];

/** A shop context for component tests: `aurora`, the given role (owner by default), one membership. */
export function testShopValue(overrides: Partial<ShopContextValue> & { role?: MemberRole } = {}): ShopContextValue {
    const { role = "owner", ...rest } = overrides;
    return {
        shop: TEST_SHOP,
        shopName: "Aurora",
        membership: { id: 1, role },
        capabilities: testCapabilities(),
        memberships: [
            {
                membership_id: 1,
                role,
                shop: { id: 1, slug: TEST_SHOP, name: "Aurora", logo: null, status: "active" },
            } as ShopContextValue["memberships"][number],
        ],
        account: { id: 7, email: "team@raayti.dev", display_name: "Team" } as ShopContextValue["account"],
        pendingInvitations: 0,
        shopsMeter: { used: 1, max: 5 },
        impersonatedBy: null,
        ...rest,
    };
}

/** Wraps a component under test in the shop shell's context, as `[shop]/(authenticated)/layout.tsx` does. */
export function TestShop({ children, value }: { children: ReactNode; value?: ShopContextValue }) {
    return <ShopProvider value={value ?? testShopValue()}>{children}</ShopProvider>;
}
