"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { RecordStats } from "#/components/record/record-stats";
import { formatDate, formatMoney, formatMonthYear, formatNumber, formatRelativeTime } from "#/lib/format";
import { routes } from "#/lib/routes";
import { scopeFilter } from "#/lib/table-view";
import type { AdminCustomer } from "#/lib/types";

/**
 * The customer's value at a glance (§1.10, §4.B): orders, lifetime spend (paid orders only), the
 * average order and how long ago they last bought. The orders count links to their filtered list.
 */
export function CustomerStats({ customer, locale }: { customer: AdminCustomer; locale: Locale }) {
    const t = useTranslations("Customers.detail.stats");
    const ordersHref = routes.orders.list.generate(undefined, { filter: [scopeFilter("customer_id", customer.id)] });
    return (
        <RecordStats
            items={[
                {
                    label: t("orders"),
                    value: formatNumber(customer.ordersCount, locale),
                    context:
                        customer.firstOrderAt === null
                            ? t("noOrdersYet")
                            : t("since", { date: formatMonthYear(customer.firstOrderAt, locale) }),
                    href: customer.ordersCount > 0 ? ordersHref : undefined,
                },
                { label: t("spent"), value: formatMoney(customer.totalSpent, locale), context: t("paidOnly") },
                { label: t("average"), value: formatMoney(customer.averageOrderValue, locale), context: t("perOrder") },
                {
                    label: t("lastOrder"),
                    value: customer.lastOrderAt === null ? "—" : formatRelativeTime(customer.lastOrderAt, locale),
                    context: customer.lastOrderAt === null ? t("noOrdersYet") : formatDate(customer.lastOrderAt, locale),
                },
            ]}
        />
    );
}
