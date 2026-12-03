"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { CountTabs } from "#/components/CountTabs";
import { Button } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { ChevronDown } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { OrderCountsMap } from "#/lib/queries/orders";
import type { OrderStatus } from "#/lib/types";
import { cn } from "#/lib/utils";

export type StatusTabKey = OrderStatus | "any" | "trashed";

/** The statuses an owner works through every day: always visible as tabs. */
const MAIN_TABS: StatusTabKey[] = ["any", "pending", "processing", "on_hold", "completed"];

/** The rest live behind a "More statuses" menu so the strip never overflows (spec §6.2). */
const MORE_TABS: StatusTabKey[] = ["cancelled", "refunded", "failed", "draft", "trashed"];

interface StatusTabsProps {
    value: StatusTabKey;
    onChange: (next: StatusTabKey) => void;
    counts?: OrderCountsMap;
    locale: Locale;
}

/**
 * Tab strip across the top of the orders list. The five everyday statuses are tabs; the other five
 * sit in a "More statuses" menu at the strip's end. Picking one from the menu shows it as an extra
 * active tab, so the underline always marks the current view. Counts are sourced from
 * `useOrderCounts()`; the shared {@link CountTabs} keeps every count slot rendered (a muted
 * placeholder until the request resolves) so the strip never re-measures.
 */
export function StatusTabs({ value, onChange, counts, locale }: StatusTabsProps) {
    const t = useTranslations("Orders.list");
    const statusT = useTranslations("OrderStatus");
    const visible = MORE_TABS.includes(value) ? [...MAIN_TABS, value] : MAIN_TABS;
    return (
        <div className="flex min-w-0 items-center gap-3 border-border border-b">
            {/** The strip's own divider is dropped here: this row draws one hairline under the tabs and the menu together. */}
            <div className="min-w-0 flex-1 [&_[data-slot=tabs]>div]:border-b-0">
                <CountTabs
                    aria-label={t("title")}
                    value={value}
                    onChange={onChange}
                    locale={locale}
                    tabs={visible.map((key) => ({ key, label: statusTabLabel(key, t, statusT), count: countFor(counts, key) }))}
                />
            </div>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={(props) => (
                        <Button {...props} variant="ghost" size="sm" className="shrink-0 text-muted-foreground">
                            {t("tabs.more")}
                            <ChevronDown aria-hidden="true" />
                        </Button>
                    )}
                />
                <DropdownMenuContent align="end">
                    <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as StatusTabKey)}>
                        {MORE_TABS.map((key) => {
                            const count = countFor(counts, key);
                            return (
                                <DropdownMenuRadioItem key={key} value={key}>
                                    <span className="flex-1">{statusTabLabel(key, t, statusT)}</span>
                                    <span
                                        className={cn("text-faint text-micro tabular-nums", count === undefined && "invisible")}
                                    >
                                        {formatNumber(count ?? 0, locale)}
                                    </span>
                                </DropdownMenuRadioItem>
                            );
                        })}
                    </DropdownMenuRadioGroup>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}

function countFor(counts: OrderCountsMap | undefined, key: StatusTabKey): number | undefined {
    if (counts === undefined) return undefined;
    if (key === "any") return counts.all;
    return counts[key];
}

export function statusTabLabel(
    key: StatusTabKey,
    t: ReturnType<typeof useTranslations>,
    statusT: ReturnType<typeof useTranslations>,
): string {
    if (key === "any") return t("tabs.all");
    if (key === "trashed") return t("tabs.trashed");
    return statusT(key);
}
