"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useTranslations } from "next-intl";

import { CountTabs } from "#/components/CountTabs";
import type { OrderCountsMap } from "#/lib/queries/orders";
import type { OrderStatus } from "#/lib/types";

export type StatusTabKey = OrderStatus | "any" | "trashed";

const TAB_ORDER: StatusTabKey[] = [
    "any",
    "pending",
    "processing",
    "on_hold",
    "completed",
    "cancelled",
    "refunded",
    "failed",
    "draft",
    "trashed",
];

interface StatusTabsProps {
    value: StatusTabKey;
    onChange: (next: StatusTabKey) => void;
    counts?: OrderCountsMap;
    locale: Locale;
}

/**
 * Tab strip across the top of the orders list. Counts are sourced from `useOrderCounts()`; the
 * shared {@link CountTabs} keeps every count slot rendered (a muted placeholder until the request
 * resolves) so the strip never re-measures.
 */
export function StatusTabs({ value, onChange, counts, locale }: StatusTabsProps) {
    const t = useTranslations("Orders.list");
    const statusT = useTranslations("OrderStatus");
    return (
        <CountTabs
            aria-label={t("title")}
            value={value}
            onChange={onChange}
            locale={locale}
            tabs={TAB_ORDER.map((key) => ({ key, label: labelFor(key, t, statusT), count: countFor(counts, key) }))}
        />
    );
}

function countFor(counts: OrderCountsMap | undefined, key: StatusTabKey): number | undefined {
    if (counts === undefined) return undefined;
    if (key === "any") return counts.all;
    return counts[key];
}

function labelFor(key: StatusTabKey, t: ReturnType<typeof useTranslations>, statusT: ReturnType<typeof useTranslations>): string {
    if (key === "any") return t("tabs.all");
    if (key === "trashed") return t("tabs.trashed");
    return statusT(key);
}
