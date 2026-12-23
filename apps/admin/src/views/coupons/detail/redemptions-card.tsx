"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { EmptyState } from "#/components/empty-state";
import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { formatDate, formatMoney, formatOrderNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { type CouponRedemptionRow, useCouponRedemptions } from "#/lib/queries/coupons";
import { routes } from "#/lib/routes";
import { scopeFilter } from "#/lib/table-view";
import type { AdminCoupon } from "#/lib/types";

/** The last orders that used the coupon. */
export function RedemptionsCard({ coupon }: { coupon: AdminCoupon }) {
    const t = useTranslations("Coupons.editor");
    const locale = useLocale() as Locale;
    const { data, isPending } = useCouponRedemptions(coupon.id, 1, 10);
    const rows: CouponRedemptionRow[] = data?.data ?? [];
    const total = data?.meta?.total ?? rows.length;
    return (
        <RecordCard
            title={t("cards.redemptions")}
            action={
                total > 0 ? (
                    <Button
                        variant="ghost"
                        size="sm"
                        render={
                            <Link
                                href={
                                    routes.orders.list.generate(undefined, {
                                        filter: [scopeFilter("coupon_id", coupon.id)],
                                    }) as never
                                }
                            />
                        }
                    >
                        {t("redemptions.all")}
                    </Button>
                ) : undefined
            }
            bodyClassName={rows.length > 0 ? "py-1" : undefined}
        >
            {isPending ? (
                <p className="text-muted-foreground text-ui">…</p>
            ) : rows.length === 0 ? (
                <EmptyState
                    illustration="coupons"
                    title={t("redemptions.empty")}
                    description={t("redemptions.emptyDescription")}
                />
            ) : (
                <ul className="flex flex-col divide-y divide-border-subtle">
                    {rows.map((row) => (
                        <RedemptionRow key={row.id} row={row} locale={locale} />
                    ))}
                </ul>
            )}
        </RecordCard>
    );
}

function RedemptionRow({ row, locale }: { row: CouponRedemptionRow; locale: Locale }) {
    const t = useTranslations("Coupons.editor.redemptions");
    const who = row.customer_name ?? row.email_snapshot ?? t("guest");
    return (
        <li className="flex items-center gap-3 py-2.5">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <Link
                    href={routes.orders.detail.generate({ id: row.order_id }) as never}
                    className="w-fit font-medium text-foreground text-ui hover:underline"
                >
                    {t("order", { number: formatOrderNumber(row.order_number ?? row.order_id, locale) })}
                </Link>
                <span className="truncate text-meta text-muted-foreground">
                    {row.customer_name === null && row.email_snapshot !== null ? <bdi dir="ltr">{who}</bdi> : who}
                </span>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 text-end">
                <span className="text-foreground text-ui tabular-nums">
                    {row.discount_minor === null ? "—" : t("discount", { amount: formatMoney(row.discount_minor, locale) })}
                </span>
                {row.redeemed_at !== null && (
                    <time
                        dateTime={row.redeemed_at}
                        title={formatDate(row.redeemed_at, locale)}
                        className="text-meta text-muted-foreground"
                    >
                        {formatRelativeTime(row.redeemed_at, locale)}
                    </time>
                )}
            </div>
        </li>
    );
}
