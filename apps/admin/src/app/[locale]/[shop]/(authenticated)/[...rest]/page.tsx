import { notFound } from "next/navigation";

import { requireMembership } from "#/lib/auth";
import { tabMetadata } from "#/lib/tab/metadata";

export const generateMetadata = tabMetadata("notFound");

/**
 * Any `/<shop>/<path>` no page matches. The shell's membership guard runs first, so a deep route typed
 * without its shop out of habit (`/products/new` instead of `/aurora/products/new`) gets the guard's
 * last-shop redirect, and a stranger gets the same not-found as for an unknown shop. A member sees
 * "page not found" inside their shop, never that the shop is unavailable.
 */
export default async function ShopUnmatchedPage({ params }: { params: Promise<{ locale: string; shop: string }> }) {
    const { locale, shop } = await params;
    await requireMembership(locale, shop);
    notFound();
}
