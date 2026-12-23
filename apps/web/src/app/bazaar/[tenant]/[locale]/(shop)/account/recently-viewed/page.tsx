import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getRecentlyViewed } from "#/lib/data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { RecentlyViewedSkeleton } from "#/templates/bazaar/account/skeleton";
import { AccountRecentlyViewedView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("recent");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/recently-viewed` (bazaar): the viewing history (newest first, up to 50). */
async function RecentlyViewedPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const rows = await getRecentlyViewed(50);
    return <AccountRecentlyViewedView products={rows.map((row) => row.product)} />;
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function RecentlyViewedPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.recentlyViewed.generate()} fallback={<RecentlyViewedSkeleton />}>
            {() => <RecentlyViewedPageContent {...props} />}
        </ShopperHole>
    );
}
