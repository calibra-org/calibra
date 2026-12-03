import { cn } from "@raayti/shared";
import { CircleCheckBig, CircleX, RotateCcw, Truck } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { ORDER_TABS, type OrderTab, type OrderTabCounts } from "#/lib/account-orders";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export const ORDER_TAB_ICONS = { current: Truck, delivered: CircleCheckBig, returned: RotateCcw, cancelled: CircleX } as const;

/**
 * The order tab strip with a count per tab. The count chip is always rendered with a fixed minimum
 * width (a muted dash while unknown), and active / inactive tabs share one font weight, so switching
 * tabs or counts arriving never shifts the strip.
 */
export async function OrderTabsBar({ active, counts }: { active: OrderTab; counts: OrderTabCounts | null }) {
    const [t, locale] = await Promise.all([getTranslations("accountOrders"), getLocale()]);
    return (
        <nav aria-label={t("tabsLabel")} className="scrollbar-none -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <ul className="flex min-w-max gap-1 border-b border-border">
                {ORDER_TABS.map((tab) => {
                    const isActive = tab === active;
                    const count = counts?.[tab];
                    return (
                        <li key={tab}>
                            <Link
                                href={routes.account.orders.generate(undefined, { tab: tab })}
                                aria-current={isActive ? "page" : undefined}
                                className={cn(
                                    "relative flex items-center gap-2 px-3 pt-2 pb-3 text-sm font-semibold transition",
                                    isActive ? "text-accent-ink" : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {t(`tabs.${tab}`)}
                                <span
                                    className={cn(
                                        "inline-grid h-5 min-w-6 place-items-center rounded-md px-1.5 text-xs font-bold tabular-nums",
                                        isActive ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
                                    )}
                                >
                                    {count === undefined ? "–" : formatNumber(count, locale)}
                                </span>
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "absolute inset-x-2 -bottom-px h-0.5 rounded-full transition",
                                        isActive ? "bg-accent" : "bg-transparent",
                                    )}
                                />
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}

/** The overview's "my orders" counters: one tile per tab, linking into it. */
export async function OrderCounters({ counts }: { counts: OrderTabCounts | null }) {
    const [t, locale] = await Promise.all([getTranslations("accountOrders"), getLocale()]);
    const tones: Record<OrderTab, string> = {
        current: "bg-info-soft text-info-ink",
        delivered: "bg-success-soft text-success-ink",
        returned: "bg-warning-soft text-warning-ink",
        cancelled: "bg-muted text-muted-foreground",
    };
    return (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {ORDER_TABS.map((tab) => {
                const Icon = ORDER_TAB_ICONS[tab];
                return (
                    <li key={tab}>
                        <Link
                            href={routes.account.orders.generate(undefined, { tab: tab })}
                            className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3.5 transition hover:border-border-strong hover:shadow-xs"
                        >
                            <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl", tones[tab])}>
                                <Icon aria-hidden="true" className="size-5.5" />
                            </span>
                            <span className="min-w-0">
                                <span className="block text-base font-extrabold text-foreground tabular-nums">
                                    {t("ordersCount", {
                                        count: counts?.[tab] ?? 0,
                                        formatted: formatNumber(counts?.[tab] ?? 0, locale),
                                    })}
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">{t(`tabs.${tab}`)}</span>
                            </span>
                        </Link>
                    </li>
                );
            })}
        </ul>
    );
}
