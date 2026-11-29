"use client";

import { cn } from "@calibra/shared";
import { Bookmark, ShoppingCart } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";

export type CartTab = "cart" | "next";

/**
 * "سبد خرید" / "خرید بعدی" tabs with live counts. The count sits in a fixed-width, tabular-figure
 * badge, so a count changing from 9 to 10 (or a tab gaining its first item) never shifts the labels.
 * The active tab is mirrored to `?tab=next` so a link (or a refresh) lands on the same tab.
 */
export function CartTabs({
    active,
    cartCount,
    nextCount,
    onChange,
}: {
    active: CartTab;
    cartCount: number;
    nextCount: number;
    onChange: (tab: CartTab) => void;
}) {
    const t = useTranslations("cart");
    const locale = useLocale();
    const tabs: { key: CartTab; label: string; count: number; Icon: typeof ShoppingCart }[] = [
        { key: "cart", label: t("tabCart"), count: cartCount, Icon: ShoppingCart },
        { key: "next", label: t("tabNext"), count: nextCount, Icon: Bookmark },
    ];
    const select = (tab: CartTab) => {
        onChange(tab);
        try {
            const url = new URL(window.location.href);
            if (tab === "next") url.searchParams.set("tab", "next");
            else url.searchParams.delete("tab");
            window.history.replaceState(window.history.state, "", url);
        } catch {
            /** History unavailable — the tab still switches. */
        }
    };
    return (
        <div role="tablist" aria-label={t("title")} className="flex gap-1 border-b border-border">
            {tabs.map(({ key, label, count, Icon }) => {
                const selected = active === key;
                return (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        id={`cart-tab-${key}`}
                        aria-selected={selected}
                        aria-controls={`cart-panel-${key}`}
                        onClick={() => select(key)}
                        className={cn(
                            "relative -mb-px inline-flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-semibold transition sm:px-4",
                            selected
                                ? "border-accent-ink text-accent-ink"
                                : "border-transparent text-muted-foreground hover:text-foreground",
                        )}
                    >
                        <Icon aria-hidden="true" className="size-4.5" />
                        {label}
                        <span
                            className={cn(
                                "inline-flex h-5 min-w-7 items-center justify-center rounded-full px-1.5 text-xs tabular-nums",
                                selected ? "bg-accent-soft text-accent-ink" : "bg-muted text-muted-foreground",
                            )}
                        >
                            {formatNumber(count, locale)}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
