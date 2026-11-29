"use client";

import type { Locale } from "@calibra/shared/i18n";

import { CountTabs } from "#/components/CountTabs";
import type { CustomerTabKey } from "#/lib/queries/customers";
import type { AdminCustomerCounts } from "#/lib/types";

const TAB_ORDER: CustomerTabKey[] = ["any", "account", "guest", "big", "new", "inactive", "no_address", "trashed"];

interface CustomerStatusTabsProps {
    value: CustomerTabKey;
    onChange: (next: CustomerTabKey) => void;
    counts?: AdminCustomerCounts;
    locale: Locale;
    t: (key: string) => string;
}

function tabCount(counts: AdminCustomerCounts | undefined, key: CustomerTabKey): number | undefined {
    if (counts === undefined) return undefined;
    switch (key) {
        case "any":
            return counts.all;
        case "account":
            return counts.accountHolders;
        case "guest":
            return counts.guest;
        case "big":
            return counts.bigSpenders;
        case "new":
            return counts.new30d;
        case "inactive":
            return counts.inactive180d;
        case "no_address":
            return counts.noAddress;
        case "trashed":
            return counts.trashed;
    }
}

/**
 * Tab strip across the top of the customers list. Mirrors the Orders workbench: `variant="line"`
 * underline-active style with the count rendered as a muted parenthetical through the shared
 * {@link CountTabs} (a muted `(–)` placeholder until counts resolve, so the strip never re-measures).
 */
export function CustomerStatusTabs({ value, onChange, counts, locale, t }: CustomerStatusTabsProps) {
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
