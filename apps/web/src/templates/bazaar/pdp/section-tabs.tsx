import { useLocale, useTranslations } from "next-intl";
import type { MouseEvent } from "react";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { CountBadge } from "../ui/badge";
import { FOCUS_RING } from "../ui/styles";

export interface SectionNavItem {
    id: string;
    label: string;
    count?: number;
    /** The section is hidden on this device (Composer), so its tab is too. */
    hideOn?: "mobile" | "desktop" | null;
}

/**
 * The section bar's look (Introduction · Specifications · Reviews). `SectionNav` drives it; the
 * page's loading state draws it as it is, `inert`. A single section needs no bar.
 */
export function SectionTabs({
    items,
    active,
    onSelect,
    inert,
    className,
}: {
    items: SectionNavItem[];
    active: string;
    onSelect?: (event: MouseEvent<HTMLAnchorElement>, id: string) => void;
    inert?: boolean;
    className?: string;
}) {
    const t = useTranslations("bazaar.pdp");
    const locale = useLocale();
    if (items.length < 2) return null;
    return (
        <nav
            aria-label={t("sections")}
            inert={inert}
            className={cn(
                "sticky top-(--sticky-top) z-sticky-bar -mx-4 border-b border-divider bg-surface px-2 transition-[top] duration-250 lg:mx-0 lg:px-0",
                className,
            )}
        >
            <ul data-drag-scroll="" className="flex gap-1 overflow-x-auto scrollbar-none">
                {items.map((item) => {
                    const current = item.id === active;
                    return (
                        <li
                            key={item.id}
                            className={cn(
                                "shrink-0",
                                item.hideOn === "mobile" && "max-lg:hidden",
                                item.hideOn === "desktop" && "lg:hidden",
                            )}
                        >
                            <a
                                href={`#${item.id}`}
                                aria-current={current ? "location" : undefined}
                                onClick={onSelect ? (event) => onSelect(event, item.id) : undefined}
                                className={cn(
                                    "pressable relative inline-flex h-12 items-center gap-1.5 px-3 text-body font-medium",
                                    FOCUS_RING,
                                    current ? "font-bold text-accent-ink" : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {/* Both weights share one cell, so the tab keeps its width when it becomes the current one. */}
                                <span className="grid">
                                    <span className="col-start-1 row-start-1">{item.label}</span>
                                    <span aria-hidden="true" className="invisible col-start-1 row-start-1 h-0 font-bold">
                                        {item.label}
                                    </span>
                                </span>
                                <CountBadge
                                    count={item.count}
                                    format={(value) => formatNumber(Number(value), locale)}
                                    tone="neutral"
                                />
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "absolute inset-x-3 bottom-0 h-0.5 rounded-pill bg-accent transition-opacity duration-150",
                                        current ? "opacity-100" : "opacity-0",
                                    )}
                                />
                            </a>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
