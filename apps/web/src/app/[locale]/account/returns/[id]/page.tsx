import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { ItemThumb } from "#/components/account/order-card";
import { CancelReturnButton, ReturnStatusBadge, ReturnSteps } from "#/components/account/return-parts";
import { Price } from "#/components/money";
import { Card, Notice } from "#/components/ui/misc";
import { getReturn } from "#/lib/account-data";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const [{ id }, t, locale] = await Promise.all([params, getTranslations("returns"), getLocale()]);
    const row = Number.isFinite(Number(id)) ? await getReturn(Number(id)).catch(() => null) : null;
    return {
        title: row ? t("number", { number: localDigits(row.return_number, locale) }) : t("title"),
        robots: { index: false },
    };
}

/** One return request: progress, the shop's note, items with refund estimates, photos and dates. */
async function ReturnPageContent({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const returnId = Number(id);
    if (!Number.isInteger(returnId) || returnId <= 0) notFound();
    const row = await getReturn(returnId);
    if (!row) notFound();
    const [t, activeLocale] = await Promise.all([getTranslations("returns"), getLocale()]);
    const dates: Array<[string, string | null]> = [
        ["requestedOn", row.requested_at],
        ["decidedOn", row.decided_at],
        ["receivedOn", row.received_at],
        ["refundedOn", row.refunded_at],
        ["cancelledOn", row.cancelled_at],
    ];

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-extrabold text-foreground">
                    {t("number", { number: localDigits(row.return_number, activeLocale) })}
                </h1>
                <ReturnStatusBadge status={row.status} />
                <Link
                    href={routes.account.order.generate({ id: row.order_id })}
                    className="text-sm font-semibold text-accent-ink hover:underline"
                >
                    {t("forOrder", { number: localDigits(row.order_number ?? row.order_id, activeLocale) })}
                </Link>
            </div>

            <Card className="p-5 sm:p-6">
                <ReturnSteps status={row.status} />
                {row.status === "approved" ? (
                    <Notice tone="info" className="mt-5">
                        {t("approvedHelp")}
                    </Notice>
                ) : null}
                {row.admin_note ? (
                    <Notice tone={row.status === "rejected" ? "danger" : "neutral"} title={t("shopNote")} className="mt-5">
                        {row.admin_note}
                    </Notice>
                ) : null}
                {row.status === "refunded" && row.refund_amount !== null ? (
                    <Notice tone="success" className="mt-5">
                        {t("refundedAmount")} <Price value={row.refund_amount} className="font-bold" />
                    </Notice>
                ) : null}
                {row.status === "requested" ? (
                    <div className="mt-5">
                        <CancelReturnButton returnId={row.id} />
                    </div>
                ) : null}
            </Card>

            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
                <Card className="p-5 sm:p-6">
                    <h2 className="mb-3 font-bold text-foreground">{t("items")}</h2>
                    <ul className="divide-y divide-border">
                        {row.items.map((item) => (
                            <li key={item.id} className="flex items-center gap-3 py-3 text-sm">
                                <ItemThumb src={item.image_url} alt={item.name ?? ""} />
                                <div className="min-w-0 flex-1">
                                    <p className="font-semibold text-foreground">{item.name}</p>
                                    <p className="text-xs text-muted-foreground">
                                        {t("qty", { qty: formatNumber(item.quantity, activeLocale) })}
                                    </p>
                                </div>
                                <Price value={item.refund_estimate} className="text-sm font-bold text-foreground" />
                            </li>
                        ))}
                    </ul>
                    <p className="mt-2 text-xs text-muted-foreground">{t("estimateHint")}</p>
                    <div className="mt-5 space-y-1 text-sm">
                        <p className="font-bold text-foreground">{t("reason")}</p>
                        <p className="text-muted-foreground">{t(`reasons.${row.reason}`)}</p>
                        {row.description ? (
                            <p className="leading-7 whitespace-pre-line text-foreground">{row.description}</p>
                        ) : null}
                    </div>
                    {row.photos.length > 0 ? (
                        <ul className="mt-4 flex flex-wrap gap-2">
                            {row.photos.map((url) => (
                                <li key={url}>
                                    <a
                                        href={url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="block size-24 overflow-hidden rounded-lg border border-border"
                                    >
                                        {/* oxlint-disable-next-line nextjs/no-img-element -- the shopper's own photo from the media bucket */}
                                        <img src={url} alt={t("photoAlt")} className="size-full object-cover" />
                                    </a>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </Card>
                <Card className="p-5 sm:p-6">
                    <h2 className="mb-3 font-bold text-foreground">{t("dates")}</h2>
                    <dl className="space-y-2 text-sm">
                        {dates
                            .filter(([, value]) => value)
                            .map(([key, value]) => (
                                <div key={key} className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">{t(key)}</dt>
                                    <dd className="font-semibold text-foreground">{formatDate(value, activeLocale)}</dd>
                                </div>
                            ))}
                    </dl>
                </Card>
            </div>
        </div>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function ReturnPage(props: { params: Params }) {
    return (
        <ShopperHole
            returnTo={props.params.then(({ id }) => routes.account.return.generate({ id }))}
            fallback={<AccountSkeleton />}
        >
            {() => <ReturnPageContent {...props} />}
        </ShopperHole>
    );
}
