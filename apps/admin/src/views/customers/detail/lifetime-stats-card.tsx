"use client";

import type { Locale } from "@raayti/shared/i18n";

import { formatMoney, formatNumber, formatRelativeTime } from "#/lib/format";
import type { AdminCustomer } from "#/lib/types";

interface LifetimeStatsCardProps {
    customer: AdminCustomer;
    locale: Locale;
    t: (key: string, values?: Record<string, number>) => string;
}

/**
 * Four lifetime figures inside the section card. Plain label / value pairs on a hairline-divided
 * row — not KPI tiles, which would put a card inside a card (spec §6.5).
 */
export function LifetimeStatsCard({ customer, locale, t }: LifetimeStatsCardProps) {
    const stats = [
        { key: "orders", label: t("totalOrders"), value: formatNumber(customer.ordersCount, locale) },
        { key: "spent", label: t("totalSpent"), value: formatMoney(customer.totalSpent, locale) },
        { key: "average", label: t("averageOrder"), value: formatMoney(customer.averageOrderValue, locale) },
        {
            key: "last",
            label: t("lastOrder"),
            /** Same relative formatter as the list and the timeline (months past 30 days, not `191 days`). */
            value: customer.lastOrderAt === null ? "—" : formatRelativeTime(customer.lastOrderAt, locale),
        },
    ];
    return (
        /** Container steps, not viewport ones: the card sits in a column whose width varies with the aside. */
        <div className="@container">
            <dl className="grid grid-cols-1 gap-y-3 @sm:grid-cols-2 @3xl:grid-cols-4 @3xl:divide-x @3xl:divide-border @3xl:rtl:divide-x-reverse">
                {stats.map((stat) => (
                    <div key={stat.key} className="flex min-w-0 flex-col gap-0.5 @3xl:px-4 @3xl:first:ps-0 @3xl:last:pe-0">
                        <dt className="text-meta text-muted-foreground">{stat.label}</dt>
                        <dd className="break-words font-semibold text-foreground-heading text-heading tabular-nums">
                            {stat.value}
                        </dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
