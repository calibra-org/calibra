import { Children, type ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { RailViewport } from "./rail-viewport";

/**
 * A horizontal rail: native scroll-snap (0 KB of carousel JS on touch, server-rendered for LCP) with
 * desktop arrows. Each child becomes one snap item; `itemClassName` sets the item width (e.g.
 * `w-38 lg:w-42` for compact product cards). Put the heading (`SectionHeader`) above it yourself, or
 * use the product rails in `product/` that do both.
 *
 * ```tsx
 * <Rail label={t("newest")} itemClassName="w-38 lg:w-42">
 *     {products.map((p) => <ProductCard key={p.id} product={p} variant="compact" />)}
 * </Rail>
 * ```
 */
export function Rail({
    label,
    children,
    itemClassName,
    className,
    arrows = true,
    quiet = false,
}: {
    /** Accessible name of the rail region. */
    label: string;
    children: ReactNode;
    itemClassName?: string;
    className?: string;
    arrows?: boolean;
    /** Arrows on hover / focus only, with an edge fade (see `RailViewport`). */
    quiet?: boolean;
}) {
    const items = Children.toArray(children);
    if (items.length === 0) return null;
    return (
        <RailViewport label={label} className={className} arrows={arrows} quiet={quiet}>
            {items.map((child, index) => (
                <li key={index} className={cn("shrink-0 snap-start", itemClassName)}>
                    {child}
                </li>
            ))}
        </RailViewport>
    );
}
