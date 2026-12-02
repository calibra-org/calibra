"use client";

import type { Locale } from "@raayti/shared/i18n";

import { TabCount, useStableCounts } from "#/components/ui/tab-count";
import { Tabs, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { formatNumber } from "#/lib/format";
import { useHydrated } from "#/lib/hooks/use-hydrated";
import { cn } from "#/lib/utils";

export interface CountTab<K extends string> {
    key: K;
    label: string;
    /** List size behind the tab; `undefined` until the counts query resolves. */
    count: number | undefined;
}

interface CountTabsProps<K extends string> {
    tabs: readonly CountTab<K>[];
    value: K;
    onChange: (next: K) => void;
    locale: Locale;
    "aria-label"?: string;
    /** Extra classes for the `TabsList` (gap, height, `w-max` inside a scroll wrapper …). */
    listClassName?: string;
    /** Use the list's own sideways scroll + edge fades (off when a parent wrapper scrolls). */
    scrollable?: boolean;
}

/**
 * The admin's one status-tab strip with counts (orders, coupons, customers, products, reviews,
 * the taxonomy workbenches). Line-variant tabs (spec §6.2) whose label is followed by a faint
 * `text-micro` count with no parentheses.
 *
 * Layout-stable by construction: the count slot is always rendered ({@link TabCount} shows a muted
 * `–` until the first count lands), counts are remembered across refetches
 * ({@link useStableCounts}), and the trigger keeps one font weight active or not — so switching tabs
 * or refetching counts never re-measures the strip.
 *
 * Counts wait for hydration: the shell's sidebar shares the counts query, and when its fetch lands
 * before the page's loading boundary hydrates, the strip would render numbers over the server's `–`
 * (a hydration mismatch that makes React re-render the whole page client-side).
 */
export function CountTabs<K extends string>({
    tabs,
    value,
    onChange,
    locale,
    "aria-label": ariaLabel,
    listClassName,
    scrollable = true,
}: CountTabsProps<K>) {
    const hydrated = useHydrated();
    const counts = useStableCounts<K>(
        Object.fromEntries(tabs.map((tab) => [tab.key, hydrated ? tab.count : undefined])) as Partial<Record<K, number>>,
    );
    return (
        <Tabs value={value} onValueChange={(next) => onChange(next as K)} variant="line" aria-label={ariaLabel}>
            <TabsList scrollable={scrollable} className={cn("gap-4 px-0", listClassName)}>
                {tabs.map((tab) => (
                    <TabsTrigger key={tab.key} value={tab.key} className="px-0">
                        <span>{tab.label}</span>
                        <TabCount
                            count={counts[tab.key]}
                            format={(count) => formatNumber(count, locale)}
                            placeholder="–"
                            className="min-w-4 text-faint text-micro"
                        />
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}
