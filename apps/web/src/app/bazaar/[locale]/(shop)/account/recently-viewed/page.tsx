import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { PlaceholderView } from "#/templates/bazaar/views/system";

export const metadata: Metadata = { robots: { index: false } };

/** `/account/recently-viewed` (bazaar). Placeholder until its page builder lands the view. */
export default async function RecentlyViewedPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PlaceholderView page="recentlyViewed" />;
}
