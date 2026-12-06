import { isAvailableShopStatus } from "./shop-status";

/** One membership as the resolver needs it (from `GET /staff/me`). */
export interface LandingMembership {
    shop: { slug: string; status: string };
}

/** Where `/` sends a signed-in account: one shop's dashboard, or the shop list. */
export type Landing = { kind: "shop"; slug: string } | { kind: "shops" };

/**
 * The `/` resolver (`docs/multi-workspace.md` §2.1.1). The last-used shop cookie is a hint, never
 * authority: it wins only while the account still belongs to that shop and the shop is open. Else a
 * single open shop is the answer; several, none, or only closed ones go to the shop list, which
 * explains each.
 */
export function resolveLanding(memberships: readonly LandingMembership[], lastShop: string | null): Landing {
    const open = memberships.filter((m) => isAvailableShopStatus(m.shop.status));
    if (lastShop !== null && open.some((m) => m.shop.slug === lastShop)) return { kind: "shop", slug: lastShop };
    if (open.length === 1 && open[0] !== undefined) return { kind: "shop", slug: open[0].shop.slug };
    return { kind: "shops" };
}
