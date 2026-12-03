"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { CustomerDisplayName } from "#/components/CustomerDisplayName";
import { CopyButton } from "#/components/record/copy-field";
import { RecordCard } from "#/components/record/record-card";
import { StatusBadge } from "#/components/StatusBadge";
import { IconButton } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { Mail, MessageSquare, Phone } from "#/icons";
import { formatPhone, orderCustomerIdentity, phoneHref } from "#/lib/customer-display";
import { formatAxisTick, formatMonthYear, formatNumber, moneyUnit } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useOrderCustomerStats } from "#/lib/queries/orders";
import { routes } from "#/lib/routes";
import { scopeFilter } from "#/lib/table-view";
import type { AdminOrder } from "#/lib/types";

/** «۱۲٫۵ میلیون تومان»: a lifetime total, compact. */
function compactMoney(minor: number, locale: Locale): string {
    const unit = moneyUnit(locale);
    const value = formatAxisTick(minor, locale, { money: true });
    return unit.position === "start" ? `${unit.label} ${value}` : `${value} ${unit.label}`;
}

/**
 * The lead card «مشتری» (`docs/detail-pages.md` §3.4 (1)): who ordered (a link to the customer, or
 * «مهمان»), the phone one tap away (call, copy, SMS), the email, and the history in one line
 * («۳ سفارش · ۱۲٫۵ میلیون تومان · مشتری از مهر ۱۴۰۴») with «سفارش‌های دیگر». First on a phone.
 */
export function CustomerCard({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.record.customer");
    const locale = useLocale() as Locale;
    const identity = orderCustomerIdentity(order);
    const { data: stats, isPending } = useOrderCustomerStats(order.id);
    const phone = identity.phone;
    const email = identity.email;

    /** An API from before the placed-order counts answers only the lifetime fields. */
    const ordersCount = stats === undefined ? 0 : (stats.orders_count ?? stats.lifetime_order_count ?? 0);
    const paidTotal = stats === undefined ? 0 : (stats.paid_total_minor ?? stats.lifetime_revenue_minor ?? 0);
    const history =
        order.customerId === null || stats === undefined
            ? null
            : [
                  ordersCount > 0 ? t("ordersCount", { count: ordersCount, label: formatNumber(ordersCount, locale) }) : null,
                  paidTotal > 0 ? compactMoney(paidTotal, locale) : null,
                  stats.first_order_at === null || stats.first_order_at === undefined
                      ? null
                      : t("since", { date: formatMonthYear(stats.first_order_at, locale) }),
              ]
                  .filter((part) => part !== null)
                  .join(" · ");

    return (
        <RecordCard title={t("title")} id="order-customer">
            <div className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                    {order.customerId !== null ? (
                        <Link
                            href={routes.customers.detail.generate({ id: order.customerId }) as never}
                            className="font-medium text-body text-foreground hover:text-link hover:underline"
                        >
                            <CustomerDisplayName identity={identity} />
                        </Link>
                    ) : (
                        <CustomerDisplayName identity={identity} className="font-medium text-body" />
                    )}
                    {order.isGuest && (
                        <StatusBadge tone="neutral" dot={false}>
                            {t("guest")}
                        </StatusBadge>
                    )}
                </span>
                {order.customerId !== null &&
                    (isPending ? (
                        <Skeleton className="h-4 w-48" />
                    ) : history !== null && history !== "" ? (
                        <p className="text-meta text-muted-foreground">{history}</p>
                    ) : null)}
            </div>

            {(phone || email) && (
                <ul className="flex flex-col gap-1.5">
                    {phone && (
                        <li className="flex items-center gap-1">
                            <Phone aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                            <a
                                href={phoneHref(phone)}
                                className="min-w-0 truncate ps-1 text-foreground text-ui hover:text-link hover:underline"
                            >
                                <bdi dir="ltr" className="tabular-nums">
                                    {formatPhone(phone, locale)}
                                </bdi>
                            </a>
                            <span className="ms-auto flex shrink-0 items-center">
                                <CopyButton value={phone} label={t("copyPhone")} />
                                <IconButton size="xs" aria-label={t("sms")} asChild>
                                    <a href={`sms:${phone}`}>
                                        <MessageSquare aria-hidden="true" />
                                    </a>
                                </IconButton>
                            </span>
                        </li>
                    )}
                    {email && (
                        <li className="flex items-center gap-1">
                            <Mail aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                            <a
                                href={`mailto:${email}`}
                                className="min-w-0 truncate ps-1 text-foreground text-ui hover:text-link hover:underline"
                            >
                                <bdi dir="ltr">{email}</bdi>
                            </a>
                            <span className="ms-auto flex shrink-0 items-center">
                                <CopyButton value={email} label={t("copyEmail")} />
                            </span>
                        </li>
                    )}
                </ul>
            )}

            {order.customerId !== null && ordersCount > 1 && (
                <Link
                    href={
                        routes.orders.list.generate(undefined, {
                            filter: [scopeFilter("customer_id", order.customerId)],
                        }) as never
                    }
                    className="self-start text-link text-ui hover:underline"
                >
                    {t("otherOrders")}
                </Link>
            )}
        </RecordCard>
    );
}
