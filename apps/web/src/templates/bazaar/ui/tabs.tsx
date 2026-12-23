"use client";

import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { CountBadge } from "./badge";
import { FOCUS_RING } from "./styles";

/**
 * Base UI measures the active tab from the list's PHYSICAL left edge (`--active-tab-left`) in both
 * directions, so the indicator is anchored physically too (a logical `start-0` would flip in RTL).
 */
const INDICATOR_ORIGIN = { left: 0 } as const;

export interface TabItem {
    value: string;
    label: ReactNode;
    count?: number | null;
    disabled?: boolean;
}

/**
 * Tabs on Base UI Tabs (arrow-key roving focus, `aria-selected`, panels linked). `items` render the
 * tab row; `panels` maps each value to its content (omit it to drive a URL instead — then listen to
 * `onValueChange`). `underline` has an animated accent indicator (cart, PDP, orders); `pill` is for
 * compact segment switches. `sticky` pins the row under the header.
 */
export function Tabs({
    items,
    value,
    defaultValue,
    onValueChange,
    panels,
    variant = "underline",
    sticky = false,
    formatCount,
    className,
    listClassName,
}: {
    items: TabItem[];
    value?: string;
    defaultValue?: string;
    onValueChange?: (value: string) => void;
    panels?: Record<string, ReactNode>;
    variant?: "underline" | "pill";
    sticky?: boolean;
    /** Localize count digits. */
    formatCount?: (value: string) => string;
    className?: string;
    listClassName?: string;
}) {
    return (
        <BaseTabs.Root
            value={value}
            defaultValue={defaultValue ?? items[0]?.value}
            onValueChange={(next) => onValueChange?.(String(next))}
            className={className}
        >
            <BaseTabs.List
                data-drag-scroll=""
                className={cn(
                    "relative flex overflow-x-auto scrollbar-none",
                    variant === "underline" ? "gap-1 border-b border-divider bg-surface" : "gap-2",
                    sticky && "sticky top-(--sticky-top) z-sticky-bar",
                    listClassName,
                )}
            >
                {items.map((item) => (
                    <BaseTabs.Tab
                        key={item.value}
                        value={item.value}
                        disabled={item.disabled}
                        className={cn(
                            "pressable inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap",
                            FOCUS_RING,
                            variant === "underline"
                                ? "h-12 px-3 text-body font-medium text-muted-foreground hover:text-foreground data-active:font-bold data-active:text-accent-ink"
                                : "h-8 rounded-pill border border-border px-3 text-body-sm font-medium text-foreground data-active:border-accent-ink/40 data-active:bg-chip-active data-active:text-accent-ink",
                        )}
                    >
                        {item.label}
                        <CountBadge count={item.count} format={formatCount} tone="neutral" />
                    </BaseTabs.Tab>
                ))}
                {variant === "underline" ? (
                    <BaseTabs.Indicator
                        renderBeforeHydration
                        className="absolute bottom-0 h-0.5 w-(--active-tab-width) translate-x-(--active-tab-left) rounded-pill bg-accent transition-[translate,width] duration-250 ease-(--ease-out-expo)"
                        style={INDICATOR_ORIGIN}
                    />
                ) : null}
            </BaseTabs.List>
            {panels
                ? Object.entries(panels).map(([key, content]) => (
                      <BaseTabs.Panel key={key} value={key} className="outline-none">
                          {content}
                      </BaseTabs.Panel>
                  ))
                : null}
        </BaseTabs.Root>
    );
}
