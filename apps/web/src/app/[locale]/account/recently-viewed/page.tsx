import { History } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { ProductGrid } from "#/components/product/product-card";
import { ClearHistoryButton } from "#/components/recently-viewed/clear-history-button";
import { buttonClass } from "#/components/ui/button";
import { EmptyState, PageHeader } from "#/components/ui/misc";
import { getRecentlyViewed } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("recent");
    return { title: t("title"), robots: { index: false } };
}

/** "بازدیدهای اخیر": the last products the shopper looked at (newest first, up to 50), with clear-all. */
async function RecentlyViewedPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, rows] = await Promise.all([getTranslations("recent"), getRecentlyViewed(50)]);
    return (
        <div>
            <PageHeader title={t("title")} subtitle={t("pageBody")} actions={rows.length > 0 ? <ClearHistoryButton /> : null} />
            {rows.length === 0 ? (
                <EmptyState
                    icon={<History aria-hidden="true" />}
                    title={t("empty")}
                    body={t("emptyBody")}
                    action={
                        <Link href={routes.products.generate()} className={buttonClass("primary")}>
                            {t("browse")}
                        </Link>
                    }
                />
            ) : (
                <ProductGrid products={rows.map((row) => row.product)} />
            )}
        </div>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function RecentlyViewedPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.recentlyViewed.generate()} fallback={<AccountSkeleton />}>
            {() => <RecentlyViewedPageContent {...props} />}
        </ShopperHole>
    );
}
