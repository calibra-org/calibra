"use client";

import { useTabView } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import type { ReactNode } from "react";

import { PageTabsBar } from "#/components/page-tabs";
import { TabCount, useStableCounts } from "#/components/ui/tab-count";
import { Tabs, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { formatNumber } from "#/lib/format";
import { useHydrated } from "#/lib/hooks/use-hydrated";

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
    /** Use the list's own sideways scroll + edge fades (off when a parent wrapper scrolls). */
    scrollable?: boolean;
    /**
     * `page` (default): the page's own status tabs, on the edge-to-edge {@link PageTabsBar} rule.
     * `card`: tabs at the top of a card or panel (the taxonomy workbenches), on a rule that runs out
     * through the panel's `px-3` padding to both card edges ({@link CARD_TABS_RULE}).
     */
    placement?: "page" | "card";
    /** A control on the same rule after the tabs (page placement only), e.g. a "more statuses" menu. */
    trailing?: ReactNode;
}

/** The rule under card tabs: edge to edge across a `px-3` panel, like {@link PageTabsBar} across the page. */
export const CARD_TABS_RULE = "-mx-3 border-border border-b px-3";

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
    scrollable = true,
    placement = "page",
    trailing,
}: CountTabsProps<K>) {
    const hydrated = useHydrated();
    const open = tabs.findIndex((tab) => tab.key === value);
    /** The browser tab names the open view too; the first is the list itself, so it goes unsaid. */
    useTabView(open > 0 ? (tabs[open]?.label ?? null) : null);
    const counts = useStableCounts<K>(
        Object.fromEntries(tabs.map((tab) => [tab.key, hydrated ? tab.count : undefined])) as Partial<Record<K, number>>,
    );
    const strip = (
        <Tabs value={value} onValueChange={(next) => onChange(next as K)} variant="line" aria-label={ariaLabel}>
            {/** The line variant as-is (36px tabs, `px-2.5`, the dark underline): the same tabs as the analytics reports. */}
            <TabsList scrollable={scrollable} withBorder={false} className="w-full justify-start">
                {tabs.map((tab) => (
                    <TabsTrigger key={tab.key} value={tab.key}>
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
    if (placement === "card") return <div className={CARD_TABS_RULE}>{strip}</div>;
    return <PageTabsBar trailing={trailing}>{strip}</PageTabsBar>;
}
