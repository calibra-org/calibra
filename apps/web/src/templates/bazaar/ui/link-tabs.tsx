import { useLocale } from "next-intl";
import type { ReactNode } from "react";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { FOCUS_RING } from "./styles";

export interface LinkTab {
    /** Stable id; the tab whose `value` equals `active` is the current one. */
    value: string;
    label: ReactNode;
    href: string;
    /** A count chip after the label; `undefined` renders a muted dash (unknown yet), `null` no chip. */
    count?: number | null;
}

/**
 * A URL-driven tab strip (order tabs, review tabs): every tab is a real link, so it works before
 * hydration, is crawlable and keeps the back button meaningful. Server-safe. The count chip keeps a
 * fixed minimum width and active/inactive share one weight, so switching never shifts the strip.
 * Scrolls horizontally on phones (full-bleed across the gutter) instead of wrapping.
 */
export function LinkTabs({
    tabs,
    active,
    label,
    className,
}: {
    tabs: LinkTab[];
    active: string;
    /** Accessible name of the tab navigation. */
    label: string;
    className?: string;
}) {
    const locale = useLocale();
    return (
        <nav aria-label={label} data-drag-scroll="" className={cn("-mx-4 overflow-x-auto scrollbar-none lg:mx-0", className)}>
            <ul className="flex min-w-max gap-1 border-b border-divider px-4 lg:px-0">
                {tabs.map((tab) => {
                    const isActive = tab.value === active;
                    return (
                        <li key={tab.value}>
                            <ShopLink
                                href={tab.href}
                                scroll={false}
                                aria-current={isActive ? "page" : undefined}
                                className={cn(
                                    "pressable relative flex h-12 items-center gap-2 rounded-t-control px-3 text-body font-bold",
                                    FOCUS_RING,
                                    isActive ? "text-accent-ink" : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {tab.label}
                                {tab.count === null ? null : (
                                    <span
                                        className={cn(
                                            "inline-grid h-5 min-w-6 place-items-center rounded-control px-1.5 text-caption font-bold tabular-nums",
                                            isActive ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
                                        )}
                                    >
                                        {tab.count === undefined ? "–" : formatNumber(tab.count, locale)}
                                    </span>
                                )}
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "absolute inset-x-2 -bottom-px h-0.75 rounded-t-pill transition-colors",
                                        isActive ? "bg-accent" : "bg-transparent",
                                    )}
                                />
                            </ShopLink>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
