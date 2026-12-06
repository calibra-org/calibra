import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { isShopSlug } from "#/lib/tenant/constants";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string; shop: string }>;
}

/**
 * The `/<shop>` segment checks the slug's syntax only (the non-digit slug regex, not a reserved
 * segment). A malformed slug falls to `[locale]/not-found.tsx`. The membership check lives one level
 * down, in `(authenticated)/layout.tsx`, so that its `notFound()` is caught by this segment's
 * `not-found.tsx` (Next renders the parent's boundary for a `notFound()` thrown in a layout).
 */
export default async function ShopSegmentLayout({ children, params }: LayoutProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    if (!isShopSlug(shop)) notFound();
    return children;
}
