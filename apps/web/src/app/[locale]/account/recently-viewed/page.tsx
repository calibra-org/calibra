import { History } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ProductGrid } from "#/components/product/product-card";
import { ClearHistoryButton } from "#/components/recently-viewed/clear-history-button";
import { buttonClass } from "#/components/ui/button";
import { EmptyState, PageHeader } from "#/components/ui/misc";
import { getRecentlyViewed } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("recent");
    return { title: t("title"), robots: { index: false } };
}

/** "بازدیدهای اخیر": the last products the shopper looked at (newest first, up to 50), with clear-all. */
export default async function RecentlyViewedPage({ params }: { params: Promise<{ locale: string }> }) {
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
                        <Link href="/products" className={buttonClass("primary")}>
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
