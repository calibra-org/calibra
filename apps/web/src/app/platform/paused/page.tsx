import { PauseCircle } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";

import { BrandMark } from "#/components/layout/brand";
import { PAUSED_SHOP_HEADER } from "#/lib/tenant/constants";
import { isProxyMarked, PROXY_MARK_HEADER } from "#/lib/tenant/proxy-mark";
import type { PausedShop } from "#/lib/tenant/tenant-lookup";

import { PlatformState } from "../platform-state";

export const metadata: Metadata = { title: "موقتاً بسته است" };

/**
 * The proxy's paused shop, or `null` when the request did not come through it (a browser asking for
 * `/platform/paused` directly gets the anonymous card, never a name it chose itself).
 */
async function pausedShop(): Promise<PausedShop | null> {
    const store = await headers();
    if (!isProxyMarked(store.get(PROXY_MARK_HEADER))) return null;
    const raw = store.get(PAUSED_SHOP_HEADER);
    if (!raw) return null;
    try {
        const parsed = JSON.parse(decodeURIComponent(raw)) as Partial<PausedShop>;
        if (typeof parsed.name !== "string" || parsed.name.length === 0) return null;
        return {
            name: parsed.name,
            logoUrl: typeof parsed.logoUrl === "string" ? parsed.logoUrl : null,
            message: typeof parsed.message === "string" && parsed.message.length > 0 ? parsed.message : null,
        };
    } catch {
        return null;
    }
}

/**
 * An active shop in maintenance (the API answered 503 `reason: maintenance`): waiting for signup
 * review, its trial ended unpaid, or an operator paused it. It shows the shop's own name and logo and
 * says «موقتاً بسته است», with no word about why and nothing of Raayti's.
 */
export default async function ShopPausedPage() {
    const shop = await pausedShop();
    const icon = shop ? (
        <BrandMark name={shop.name} logoUrl={shop.logoUrl} className="size-14 text-2xl" />
    ) : (
        <PauseCircle aria-hidden="true" className="size-9" />
    );
    return <PlatformState state="paused" icon={icon} heading={shop?.name} body={shop?.message ?? undefined} />;
}
