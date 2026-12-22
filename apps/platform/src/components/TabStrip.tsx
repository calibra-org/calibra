"use client";

import { useTabView } from "@raayti/panel-kit/tab";
import { useLocale } from "next-intl";
import { type KeyboardEvent, useEffect, useRef } from "react";

import { TabCount, useStableCounts } from "#/components/ui/tab-count";
import { formatChipCount, formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

export interface TabStripItem<T extends string> {
    key: T;
    label: string;
    /**
     * Count badge (list size behind the tab). `undefined` means "not known yet": the badge slot still
     * renders (a muted placeholder), and a count once known is remembered across refetches.
     */
    count?: number;
}

/**
 * The console's one underline tab strip (URL-driven views: shops list, shop detail, billing hub and
 * its sub-lists). The active underline is an inset shadow inside each tab's own box, and the list
 * clips vertical overflow, so the strip can scroll horizontally on narrow screens without ever
 * growing a stray vertical scrollbar. Arrow keys / Home / End move between tabs (mirrored under
 * RTL). `hints` shows each tab's number-key shortcut as a quiet kbd, in Persian digits under `fa`,
 * only while the strip is hovered or focused. When the tabs overflow, the edge with more tabs beyond
 * it fades (`.console-tabs-scroller`) and the active tab is scrolled into view.
 *
 * Every underline tab carries the same weight (the active one differs by colour and underline only),
 * so switching tabs never re-measures the strip and nudges its siblings. For the same reason the
 * count badge is always rendered ({@link TabCount}) and remembers its last known value
 * ({@link useStableCounts}) — a tab switch that briefly has no counts never drops the badges.
 *
 * `variant="pills"` is the secondary level (state filters inside a hub tab — all / open / overdue…):
 * compact rounded chips with counts, so two strips never stack as competing underlines.
 */
export function TabStrip<T extends string>({
    items,
    value,
    onChange,
    label,
    hints = false,
    variant = "underline",
    className,
}: {
    items: readonly TabStripItem<T>[];
    value: T;
    onChange: (key: T) => void;
    label: string;
    hints?: boolean;
    variant?: "underline" | "pills";
    className?: string;
}) {
    const locale = useLocale();
    const listRef = useRef<HTMLDivElement>(null);
    const counts = useStableCounts<T>(
        Object.fromEntries(items.map((item) => [item.key, item.count])) as Partial<Record<T, number>>,
    );
    const open = items.findIndex((item) => item.key === value);
    /** The browser tab names the open view; the first is the page itself. Pills only filter inside one. */
    useTabView(variant === "underline" && open > 0 ? (items[open]?.label ?? null) : null);
    const showCounts = items.some((item) => "count" in item);

    /** Keep the active tab in view when the strip scrolls (deep link to a late tab on a phone). */
    useEffect(() => {
        const list = listRef.current;
        const active = list?.querySelector<HTMLElement>("[role=tab][aria-selected=true]");
        if (!list || !active || list.scrollWidth <= list.clientWidth) return;
        const listBox = list.getBoundingClientRect();
        const tabBox = active.getBoundingClientRect();
        if (tabBox.left < listBox.left) list.scrollLeft -= listBox.left - tabBox.left + 24;
        else if (tabBox.right > listBox.right) list.scrollLeft += tabBox.right - listBox.right + 24;
    }, [value]);

    function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
        const forward = rtl ? "ArrowLeft" : "ArrowRight";
        const backward = rtl ? "ArrowRight" : "ArrowLeft";
        let next = -1;
        if (event.key === forward) next = (index + 1) % items.length;
        else if (event.key === backward) next = (index - 1 + items.length) % items.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = items.length - 1;
        if (next < 0) return;
        event.preventDefault();
        onChange(items[next].key);
        listRef.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
    }

    return (
        <div className={cn("group/tabs", variant === "underline" && "border-border border-b", className)}>
            <div
                ref={listRef}
                role="tablist"
                aria-label={label}
                className={cn(
                    "console-tabs-scroller -mx-1 flex overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
                    variant === "pills" && "gap-1 py-0.5",
                )}
            >
                {items.map((item, index) => {
                    const active = item.key === value;
                    return (
                        <button
                            key={item.key}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            tabIndex={active ? 0 : -1}
                            onClick={() => onChange(item.key)}
                            onKeyDown={(event) => onKeyDown(event, index)}
                            className={cn(
                                "flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm outline-none transition-colors",
                                variant === "underline"
                                    ? cn(
                                          "h-10 rounded-t-md px-3 font-medium focus-visible:bg-accent focus-visible:text-foreground",
                                          active
                                              ? "text-foreground shadow-[inset_0_-2px_0_var(--color-primary)]"
                                              : "text-muted-foreground hover:text-foreground",
                                      )
                                    : cn(
                                          "h-8 rounded-full border px-3 focus-visible:ring-2 focus-visible:ring-ring",
                                          active
                                              ? "border-selected-border bg-selected text-foreground"
                                              : "border-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                                      ),
                            )}
                        >
                            {item.label}
                            {showCounts ? (
                                <TabCount
                                    count={counts[item.key]}
                                    format={(count) => formatChipCount(count, locale)}
                                    className={cn(
                                        "rounded px-1 font-normal text-[11px] leading-4",
                                        active ? "bg-selected text-selected-foreground" : "bg-muted text-muted-foreground",
                                        counts[item.key] === 0 && !active && "text-faint",
                                    )}
                                />
                            ) : null}
                            {hints && index < 9 ? (
                                <kbd
                                    aria-hidden="true"
                                    className="hidden min-w-4 rounded border border-border-subtle px-1 text-center font-sans text-[10px] text-muted-foreground leading-4 opacity-0 transition-opacity group-focus-within/tabs:opacity-100 group-hover/tabs:opacity-100 md:inline-block"
                                >
                                    {formatNumber(index + 1, locale)}
                                </kbd>
                            ) : null}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
