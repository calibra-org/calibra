"use client";

import { createContext, type ReactNode, useContext } from "react";

import type { ShopInfo } from "./shop-info";

const ShopInfoContext = createContext<ShopInfo | null>(null);

/**
 * The signed-in owner's shop (name + live storefront origin) for client components below the
 * authenticated layout, which fetches it once with `getShopInfo()` for the top bar. `null` when that
 * call failed: consumers fall back to their own default.
 */
export function ShopInfoProvider({ shop, children }: { shop: ShopInfo | null; children: ReactNode }) {
    return <ShopInfoContext.Provider value={shop}>{children}</ShopInfoContext.Provider>;
}

/** The shop the authenticated layout resolved, or `null` (outside it, or when the call failed). */
export function useShopInfo(): ShopInfo | null {
    return useContext(ShopInfoContext);
}
