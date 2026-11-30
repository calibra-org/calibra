"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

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
 * The sticky section bar under the header (Introduction · Specifications · Reviews): each item
 * scrolls to its section, and the item of the section in view is underlined (scroll-spy through one
 * IntersectionObserver). Re-tapping the current item scrolls back to its section's start, like a
 * re-tapped tab. Sections need `id` + `scroll-mt-*` so they land below the bar.
 */
export function SectionNav({ items, className }: { items: SectionNavItem[]; className?: string }) {
    const t = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const formatCount = (value: string) => formatNumber(Number(value), locale);
    const [active, setActive] = useState(items[0]?.id ?? "");

    useEffect(() => {
        const sections = items.map((item) => document.getElementById(item.id)).filter((el): el is HTMLElement => el !== null);
        if (sections.length === 0) return;
        const visible = new Map<string, boolean>();
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) visible.set(entry.target.id, entry.isIntersecting);
                const first = items.find((item) => visible.get(item.id));
                if (first) setActive(first.id);
            },
            { rootMargin: "-120px 0px -55% 0px" },
        );
        for (const section of sections) observer.observe(section);
        return () => observer.disconnect();
    }, [items]);

    if (items.length < 2) return null;
    return (
        <nav
            aria-label={t("sections")}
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
                                onClick={(event) => {
                                    event.preventDefault();
                                    setActive(item.id);
                                    const target = document.getElementById(item.id);
                                    if (target) {
                                        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                                        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
                                        /** Move keyboard focus with the scroll, so the next Tab continues inside the section. */
                                        if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
                                        target.focus({ preventScroll: true });
                                    }
                                    window.history.replaceState(null, "", `#${item.id}`);
                                }}
                                className={cn(
                                    "pressable relative inline-flex h-12 items-center gap-1.5 px-3 text-body font-medium",
                                    FOCUS_RING,
                                    current ? "font-bold text-accent-ink" : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {item.label}
                                <CountBadge count={item.count} format={formatCount} tone="neutral" />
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
