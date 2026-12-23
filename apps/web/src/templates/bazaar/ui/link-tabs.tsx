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
 *
 * `variant="editorial"` is the magazine's quieter strip: 15px labels, the current one in ink with a
 * 2px ink bar, the rest muted, and both ends fading while the row scrolls on a phone.
 */
export function LinkTabs({
    tabs,
    active,
    label,
    variant = "default",
    className,
}: {
    tabs: LinkTab[];
    active: string;
    /** Accessible name of the tab navigation. */
    label: string;
    variant?: "default" | "editorial";
    className?: string;
}) {
    const locale = useLocale();
    const editorial = variant === "editorial";
    return (
        <nav
            aria-label={label}
            data-drag-scroll=""
            className={cn("-mx-4 overflow-x-auto scrollbar-none lg:mx-0", editorial && "scroll-px-4 max-lg:edge-fade", className)}
        >
            <ul className={cn("flex min-w-max border-b border-divider px-4 lg:px-0", editorial ? "gap-6" : "gap-1")}>
                {tabs.map((tab) => {
                    const isActive = tab.value === active;
                    return (
                        <li key={tab.value}>
                            <ShopLink
                                href={tab.href}
                                scroll={false}
                                data-keep-scroll=""
                                aria-current={isActive ? "page" : undefined}
                                className={cn(
                                    "pressable relative flex h-12 items-center gap-2 rounded-t-control font-bold",
                                    editorial ? "px-0.5 text-[0.9375rem]" : "px-3 text-body",
                                    FOCUS_RING,
                                    isActive
                                        ? editorial
                                            ? "text-foreground"
                                            : "text-accent-ink"
                                        : "text-muted-foreground hover:text-foreground",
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
                                        "absolute -bottom-px rounded-t-pill transition-colors",
                                        editorial ? "inset-x-0 h-0.5" : "inset-x-2 h-0.75",
                                        isActive ? (editorial ? "bg-foreground" : "bg-accent") : "bg-transparent",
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
