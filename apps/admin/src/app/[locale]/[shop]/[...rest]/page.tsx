import { notFound } from "next/navigation";

import { requireMembership } from "#/lib/auth";

/**
 * Any `/<shop>/<path>` no page matches. It still runs the membership guard first, so a deep route
 * typed without its shop out of habit (`/products/new` instead of `/aurora/products/new`) gets the
 * guard's last-shop redirect, and a stranger gets the same not-found as for an unknown shop.
 */
export default async function ShopUnmatchedPage({ params }: { params: Promise<{ locale: string; shop: string }> }) {
    const { locale, shop } = await params;
    await requireMembership(locale, shop);
    notFound();
}
