import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getRecentlyViewed } from "#/lib/data";
import { AccountRecentlyViewedView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("recent");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/recently-viewed` (bazaar): the viewing history (newest first, up to 50). */
export default async function RecentlyViewedPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const rows = await getRecentlyViewed(50);
    return <AccountRecentlyViewedView products={rows.map((row) => row.product)} />;
}
