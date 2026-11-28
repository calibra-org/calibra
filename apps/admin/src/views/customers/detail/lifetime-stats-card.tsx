"use client";

import type { Locale } from "@calibra/shared/i18n";

import { StatCard } from "#/components/StatCard";
import { formatMoney, formatNumber, formatRelativeTime } from "#/lib/format";
import type { AdminCustomer } from "#/lib/types";

interface LifetimeStatsCardProps {
    customer: AdminCustomer;
    locale: Locale;
    t: (key: string, values?: Record<string, number>) => string;
}

export function LifetimeStatsCard({ customer, locale, t }: LifetimeStatsCardProps) {
    return (
        /** Container steps, not viewport ones: the card sits in a column whose width varies with the aside. */
        <div className="@container">
            <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2 @3xl:grid-cols-4">
                <StatCard label={t("totalOrders")} value={formatNumber(customer.ordersCount, locale)} />
                <StatCard label={t("totalSpent")} value={formatMoney(customer.totalSpent, locale)} />
                <StatCard label={t("averageOrder")} value={formatMoney(customer.averageOrderValue, locale)} />
                <StatCard
                    label={t("lastOrder")}
                    /** Same relative formatter as the list and the timeline (months past 30 days, not `191 days`). */
                    value={customer.lastOrderAt === null ? "—" : formatRelativeTime(customer.lastOrderAt, locale)}
                />
            </div>
        </div>
    );
}
