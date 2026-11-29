"use client";

import type { Locale } from "@calibra/shared/i18n";

import { CountTabs } from "#/components/CountTabs";
import type { AdminCouponCounts, CouponTabKey } from "#/lib/types";

const TAB_ORDER: CouponTabKey[] = ["any", "active", "scheduled", "used", "disabled", "expired", "trashed"];

interface CouponStatusTabsProps {
    value: CouponTabKey;
    onChange: (next: CouponTabKey) => void;
    counts?: AdminCouponCounts;
    locale: Locale;
    t: (key: string) => string;
}

function tabCount(counts: AdminCouponCounts | undefined, key: CouponTabKey): number | undefined {
    if (counts === undefined) return undefined;
    switch (key) {
        case "any":
            return counts.all;
        case "active":
            return counts.active;
        case "scheduled":
            return counts.scheduled;
        case "used":
            return counts.used;
        case "disabled":
            return counts.disabled;
        case "expired":
            return counts.expired;
        case "trashed":
            return counts.trashed;
    }
}

export function CouponStatusTabs({ value, onChange, counts, locale, t }: CouponStatusTabsProps) {
    return (
        <CountTabs
            value={value}
            onChange={onChange}
            locale={locale}
            listClassName="gap-6"
            tabs={TAB_ORDER.map((key) => ({ key, label: t(`tabs.${key}`), count: tabCount(counts, key) }))}
        />
    );
}
