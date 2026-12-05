import { useRender } from "@base-ui/react/use-render";
import type { ComponentProps } from "react";

import { cn } from "../lib/cn";

import { type BadgeVariants, badgeVariants } from "./badge.variants";

export interface BadgeProps extends ComponentProps<"span">, BadgeVariants {
    /** Render as another element (Base UI `render` prop), e.g. a link, while keeping the badge styling. */
    render?: useRender.RenderProp;
}

/**
 * Status / label pill. Tier-2 primitive used for tags, counts, status indicators, and inline
 * annotations. Tier-4 wrappers like `OrderStatusBadge` / `CouponStatusBadge` map a domain enum
 * to `tone` so the same visual language is reused across resources.
 *
 * `dot` swaps the badge for a compact "● label" pill — used in status columns where the dot
 * carries the tone and the label reads as plain text.
 */
export function Badge({ className, variant, tone, dot, tinted, render, ref, children, ...props }: BadgeProps) {
    const resolvedTone = tone ?? "default";
    return useRender({
        render,
        ref,
        defaultTagName: "span",
        props: {
            ...props,
            "data-slot": "badge",
            className: cn(badgeVariants({ variant, tone, dot, tinted }), className),
            children: (
                <>
                    {dot && (
                        <span
                            data-slot="badge-dot"
                            aria-hidden
                            className={cn(
                                "inline-block size-1.5 rounded-full",
                                tinted ? TINTED_DOT_BG_BY_TONE[resolvedTone] : DOT_BG_BY_TONE[resolvedTone],
                            )}
                        />
                    )}
                    {children}
                </>
            ),
        },
    });
}
Badge.displayName = "Badge";

const DOT_BG_BY_TONE: Record<NonNullable<BadgeVariants["tone"]>, string> = {
    default: "bg-current",
    info: "bg-info",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
};

/** The tinted pill's dot: the optional `--{tone}-dot` hook (the hue-carrying mid solid), else the tone. */
const TINTED_DOT_BG_BY_TONE: Record<NonNullable<BadgeVariants["tone"]>, string> = {
    default: "bg-faint",
    info: "bg-[hsl(var(--info-dot,var(--info)))]",
    success: "bg-[hsl(var(--success-dot,var(--success)))]",
    warning: "bg-[hsl(var(--warning-dot,var(--warning)))]",
    danger: "bg-[hsl(var(--danger-dot,var(--danger)))]",
};

export { badgeVariants };
