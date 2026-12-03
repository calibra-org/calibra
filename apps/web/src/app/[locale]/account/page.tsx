import { ChevronLeft, ChevronRight, MessageSquareText, Package } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { AccountIdentity } from "#/components/account/account-identity";
import { AccountNav } from "#/components/account/account-nav";
import { AccountSkeleton } from "#/components/account/account-skeleton";
import { ItemThumb, OrderCard } from "#/components/account/order-card";
import { OrderCounters } from "#/components/account/order-tabs";
import { buttonClass } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/misc";
import { getAccountOrders, getAwaitingReviews, getOrderTabCounts, getProfile } from "#/lib/account-data";
import { getMe } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("title"), robots: { index: false } };
}

/**
 * Account overview (Digikala's «خلاصه فعالیت‌ها»): order counters per tab, the latest orders, and
 * products waiting for the shopper's review. On phones the identity card and the section menu live
 * here too, since there is no sidebar.
 */
async function AccountPageContent({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, tc, activeLocale, me, profile, counts, recent, awaiting] = await Promise.all([
        getTranslations("accountHome"),
        getTranslations("common"),
        getLocale(),
        getMe(),
        getProfile().catch(() => null),
        getOrderTabCounts(),
        getAccountOrders(null, 1, 2).catch(() => null),
        getAwaitingReviews().catch(() => []),
    ]);
    const Arrow = activeLocale === "fa" ? ChevronLeft : ChevronRight;
    const firstName = profile?.first_name ?? me?.customer?.first_name ?? "";

    return (
        <div className="space-y-6">
            <div className="rounded-xl border border-border bg-surface p-4 lg:hidden">
                <AccountIdentity
                    firstName={firstName}
                    lastName={profile?.last_name ?? me?.customer?.last_name ?? ""}
                    phone={profile?.phone ?? me?.customer?.phone ?? null}
                />
            </div>

            <h1 className="hidden text-2xl font-extrabold text-foreground lg:block">
                {t("hello", { name: firstName || "empty" })}
            </h1>

            <section aria-labelledby="my-orders" className="rounded-xl border border-border bg-surface p-4 sm:p-6">
                <div className="mb-4 flex items-center justify-between">
                    <h2 id="my-orders" className="text-lg font-bold text-foreground">
                        {t("myOrders")}
                    </h2>
                    <Link
                        href={routes.account.orders.generate()}
                        className="inline-flex items-center gap-1 text-sm font-semibold text-accent-ink hover:underline"
                    >
                        {tc("viewAll")}
                        <Arrow aria-hidden="true" className="size-4" />
                    </Link>
                </div>
                <OrderCounters counts={counts} />
            </section>

            {awaiting.length > 0 ? (
                <section aria-labelledby="awaiting" className="rounded-xl border border-border bg-surface p-4 sm:p-6">
                    <div className="mb-3 flex items-center justify-between gap-3">
                        <h2 id="awaiting" className="flex items-center gap-2 text-lg font-bold text-foreground">
                            <MessageSquareText aria-hidden="true" className="size-5 text-accent-ink" />
                            {t("awaitingTitle")}
                        </h2>
                        <Link
                            href={routes.account.reviews.generate()}
                            className="text-sm font-semibold text-accent-ink hover:underline"
                        >
                            {t("awaitingCta", { count: awaiting.length, formatted: formatNumber(awaiting.length, activeLocale) })}
                        </Link>
                    </div>
                    <ul className="scrollbar-none flex gap-3 overflow-x-auto">
                        {awaiting.slice(0, 8).map((row) => (
                            <li key={row.product.id}>
                                <Link href={routes.account.reviews.generate()} title={row.product.name}>
                                    <ItemThumb src={row.product.image_url} alt={row.product.name} size={72} />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            <section aria-labelledby="recent" className="space-y-3">
                <h2 id="recent" className="text-lg font-bold text-foreground">
                    {t("recentOrders")}
                </h2>
                {!recent || recent.data.length === 0 ? (
                    <EmptyState
                        icon={<Package aria-hidden="true" className="size-8" />}
                        title={t("noOrders")}
                        action={
                            <Link href={routes.products.generate()} className={buttonClass()}>
                                {tc("allProducts")}
                            </Link>
                        }
                    />
                ) : (
                    recent.data.map((order) => <OrderCard key={order.id} order={order} />)
                )}
            </section>

            <div className="rounded-xl border border-border bg-surface px-4 lg:hidden">
                <AccountNav variant="list" />
            </div>
        </div>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function AccountPage(props: { params: Promise<{ locale: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.overview.generate()} fallback={<AccountSkeleton />}>
            {() => <AccountPageContent {...props} />}
        </ShopperHole>
    );
}
