"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { ActivityFeed } from "#/components/record/activity-feed";
import { RecordCard } from "#/components/record/record-card";
import { useAddCustomerNote, useCustomerTimeline, useDeleteCustomerNote } from "#/lib/queries/customers";
import type { AdminCustomer } from "#/lib/types";

import { customerActivity, noteIdOf } from "./customer-activity";

/**
 * «فعالیت» (§4.B): orders, notes, status and consent changes in one feed, newest first, with the
 * internal-note composer on top (`n` focuses it). It replaces the separate notes and timeline cards.
 */
export function CustomerActivityCard({ customer, locale }: { customer: AdminCustomer; locale: Locale }) {
    const t = useTranslations("Customers.detail.activity");
    const statusT = useTranslations("Customers.statusBadge");
    const orderStatusT = useTranslations("OrderStatus");
    const detailT = useTranslations("Customers.detail");
    const { data: rows = [], isPending } = useCustomerTimeline(customer.id);
    const add = useAddCustomerNote(customer.id);
    const remove = useDeleteCustomerNote(customer.id);

    const items = useMemo(
        () =>
            customerActivity(
                rows,
                {
                    order: (values) => t("order", values),
                    orderStatus: (status) => t("orderStatus", { status: orderStatusT(status as never) }),
                    note: t("note"),
                    status: (to) => t("status", { status: to }),
                    statusName: (status) => (status === "active" || status === "suspended" ? statusT(status) : status),
                    reason: (reason) => t("reason", { reason }),
                    marketing: ({ channel, on }) =>
                        t(on ? "marketingOn" : "marketingOff", {
                            channel: ["email", "sms", "phone"].includes(channel)
                                ? detailT(`channel${channel.charAt(0).toUpperCase()}${channel.slice(1)}` as never)
                                : channel,
                        }),
                    impersonation: t("impersonation"),
                },
                locale,
            ),
        [rows, t, statusT, orderStatusT, detailT, locale],
    );

    return (
        <RecordCard title={t("title")}>
            <ActivityFeed
                items={items}
                isLoading={isPending}
                composer={{
                    label: t("composerLabel"),
                    placeholder: t("composerPlaceholder"),
                    onSubmit: (text) => add.mutateAsync(text),
                    focusKey: "n",
                }}
                filters={[
                    { value: "all", label: t("filters.all"), match: () => true },
                    { value: "notes", label: t("filters.notes"), match: (item) => item.kind === "note" },
                    { value: "events", label: t("filters.events"), match: (item) => item.kind !== "note" },
                ]}
                onDelete={async (item) => {
                    const id = noteIdOf(item);
                    if (id !== null) await remove.mutateAsync(id);
                }}
                emptyText={t("empty")}
            />
        </RecordCard>
    );
}
