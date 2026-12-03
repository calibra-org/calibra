"use client";

import { Star } from "#/icons";
import { cn } from "#/lib/utils";

const SIZE = { sm: "size-3", md: "size-3.5" } as const;

export interface RatingStarsProps {
    /** The rating, rounded to whole stars (a 4.4 shows four). */
    value: number;
    max?: number;
    size?: keyof typeof SIZE;
    /**
     * What a screen reader hears («۴ از ۵»). Omit it where the row is decoration next to text that
     * already says the rating (a filter option label); the stars are then hidden from assistive tech.
     */
    label?: string;
    className?: string;
}

/**
 * The one star row in the admin (grids, review cards, the review sheet, rating filters): filled stars
 * in the bright `warning-dot` amber, empty ones in `muted`, both as solid shapes so a row reads the
 * same at any size and on light or dark. Never colour stars by hand; use this.
 */
export function RatingStars({ value, max = 5, size = "sm", label, className }: RatingStarsProps) {
    const filled = Math.max(0, Math.min(max, Math.round(value)));
    return (
        <span
            className={cn("inline-flex shrink-0 items-center gap-0.5", className)}
            {...(label === undefined ? { "aria-hidden": true } : { role: "img", "aria-label": label, title: label })}
        >
            {Array.from({ length: max }, (_, index) => (
                <Star
                    // oxlint-disable-next-line react/no-array-index-key -- a fixed-length star row; the position is the identity
                    key={index}
                    data-filled={index < filled ? "" : undefined}
                    className={cn(SIZE[size], index < filled ? "fill-warning-dot text-warning-dot" : "fill-muted text-muted")}
                    aria-hidden="true"
                />
            ))}
        </span>
    );
}
