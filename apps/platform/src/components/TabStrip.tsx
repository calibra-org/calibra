"use client";

import { useLocale } from "next-intl";
import { type KeyboardEvent, useRef } from "react";

import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

export interface TabStripItem<T extends string> {
    key: T;
    label: string;
    /** Count badge (list size behind the tab). */
    count?: number;
}

/**
 * The console's one underline tab strip (URL-driven views: shops list, shop detail, billing hub and
 * its sub-lists). The active underline is an inset shadow inside each tab's own box, and the list
 * clips vertical overflow, so the strip can scroll horizontally on narrow screens without ever
 * growing a stray vertical scrollbar. Arrow keys / Home / End move between tabs (mirrored under
 * RTL). `hints` shows each tab's number-key shortcut as a quiet kbd, in Persian digits under `fa`,
 * only while the strip is hovered or focused.
 */
export function TabStrip<T extends string>({
    items,
    value,
    onChange,
    label,
    hints = false,
    className,
}: {
    items: readonly TabStripItem<T>[];
    value: T;
    onChange: (key: T) => void;
    label: string;
    hints?: boolean;
    className?: string;
}) {
    const locale = useLocale();
    const listRef = useRef<HTMLDivElement>(null);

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
        <div className={cn("group/tabs border-border border-b", className)}>
            <div
                ref={listRef}
                role="tablist"
                aria-label={label}
                className="-mx-1 flex overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                                "flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-md px-3 text-sm outline-none transition-colors",
                                "focus-visible:bg-accent/50 focus-visible:text-foreground",
                                active
                                    ? "font-medium text-foreground shadow-[inset_0_-2px_0_var(--color-primary)]"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {item.label}
                            {item.count !== undefined ? (
                                <span
                                    className={cn(
                                        "min-w-5 rounded px-1 text-center font-normal text-[11px] tabular-nums leading-4",
                                        active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
                                    )}
                                >
                                    {formatNumber(item.count, locale)}
                                </span>
                            ) : null}
                            {hints && index < 9 ? (
                                <kbd
                                    aria-hidden="true"
                                    className="hidden min-w-4 rounded border border-border/70 px-1 text-center font-sans text-[10px] text-muted-foreground leading-4 opacity-0 transition-opacity group-focus-within/tabs:opacity-100 group-hover/tabs:opacity-100 md:inline-block"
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
