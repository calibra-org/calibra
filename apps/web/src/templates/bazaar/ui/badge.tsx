import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { type BadgeTone, badgeClasses, countLabel } from "./styles";

/**
 * A small status / promo label: `sale` (discount %), `deal` ("special offer"), `fast` (delivery
 * speed), `success` / `warning` / `danger` (stock and status), `neutral`, `accent`. `shape="tag"`
 * squares the corners (card ribbons).
 */
export function Badge({
    tone,
    size,
    shape,
    icon,
    className,
    children,
}: {
    tone?: BadgeTone;
    size?: "xs" | "sm";
    shape?: "pill" | "tag";
    icon?: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    return (
        <span className={badgeClasses({ tone, size, shape, className })}>
            {icon}
            {children}
        </span>
    );
}

/**
 * A count bubble for tabs and icons (`99+` past `max`); renders nothing for zero. Pass the localized
 * digits through `format` (e.g. `(n) => formatNumber(n, locale)`).
 */
export function CountBadge({
    count,
    max = 99,
    format = (value) => value,
    tone = "accent",
    className,
}: {
    count: number | null | undefined;
    max?: number;
    format?: (value: string) => string;
    tone?: "accent" | "neutral";
    className?: string;
}) {
    const text = countLabel(count, max);
    if (text === null) return null;
    return (
        <span
            className={cn(
                "inline-grid h-5 min-w-5 place-items-center rounded-pill px-1.5 text-caption font-bold tabular-nums",
                tone === "accent" ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
                className,
            )}
        >
            {format(text)}
        </span>
    );
}
