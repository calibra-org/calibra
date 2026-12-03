import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { ItemThumb } from "#/components/account/order-card";
import { ReturnStatusBadge } from "#/components/account/return-parts";
import { buttonClass } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/misc";
import { getReturns } from "#/lib/account-data";
import { parsePage } from "#/lib/account-orders";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("returns");
    return { title: t("title"), robots: { index: false } };
}

/** The shopper's return requests, newest first, each with its status and items. */
async function ReturnsPageContent({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ page?: string }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const page = parsePage(query.page);
    const [t, tcat, activeLocale, returns] = await Promise.all([
        getTranslations("returns"),
        getTranslations("catalog"),
        getLocale(),
        getReturns(page),
    ]);
    const Arrow = activeLocale === "fa" ? ChevronLeft : ChevronRight;
    return (
        <section className="rounded-xl border border-border bg-surface p-4 sm:p-6">
            <h1 className="mb-1 text-xl font-extrabold text-foreground">{t("title")}</h1>
            <p className="mb-5 text-sm text-muted-foreground">{t("intro")}</p>
            {returns.data.length === 0 ? (
                <EmptyState
                    icon={<RotateCcw aria-hidden="true" className="size-8" />}
                    title={t("empty")}
                    body={t("emptyBody")}
                    action={
                        <Link
                            href={routes.account.orders.generate(undefined, { tab: "delivered" })}
                            className={buttonClass("outline")}
                        >
                            {t("toDelivered")}
                        </Link>
                    }
                />
            ) : (
                <ul className="space-y-3">
                    {returns.data.map((row) => (
                        <li key={row.id}>
                            <Link
                                href={routes.account.return.generate({ id: row.id })}
                                className="block rounded-xl border border-border p-4 transition hover:border-border-strong"
                            >
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-foreground">
                                        {t("number", { number: localDigits(row.return_number, activeLocale) })}
                                    </span>
                                    <ReturnStatusBadge status={row.status} />
                                    <Arrow aria-hidden="true" className="ms-auto size-4.5 text-muted-foreground" />
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    {row.order_number
                                        ? t("forOrder", { number: localDigits(row.order_number, activeLocale) })
                                        : null}
                                    {" · "}
                                    {formatDate(row.requested_at, activeLocale)}
                                    {" · "}
                                    {t(`reasons.${row.reason}`)}
                                </p>
                                <ul className="mt-3 flex flex-wrap gap-2">
                                    {row.items.map((item) => (
                                        <li key={item.id}>
                                            <ItemThumb src={item.image_url} alt={item.name ?? ""} size={52} />
                                        </li>
                                    ))}
                                </ul>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
            {returns.meta.lastPage > 1 ? (
                <nav aria-label={tcat("pagination")} className="mt-5 flex items-center justify-center gap-3 text-sm">
                    {page > 1 ? (
                        <Link
                            href={routes.account.returns.generate(undefined, { page: page - 1 })}
                            className={buttonClass("outline", "sm")}
                        >
                            {tcat("previous")}
                        </Link>
                    ) : null}
                    <span className="text-muted-foreground">
                        {tcat("page", {
                            page: formatNumber(page, activeLocale),
                            total: formatNumber(returns.meta.lastPage, activeLocale),
                        })}
                    </span>
                    {page < returns.meta.lastPage ? (
                        <Link
                            href={routes.account.returns.generate(undefined, { page: page + 1 })}
                            className={buttonClass("outline", "sm")}
                        >
                            {tcat("next")}
                        </Link>
                    ) : null}
                </nav>
            ) : null}
        </section>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function ReturnsPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ page?: string }> }) {
    return (
        <ShopperHole returnTo={routes.account.returns.generate()} fallback={<AccountSkeleton />}>
            {() => <ReturnsPageContent {...props} />}
        </ShopperHole>
    );
}
