import { Star } from "lucide-react";

import { cn } from "#/templates/bazaar/lib/cn";

import { starFills } from "../lib/pdp";

/**
 * Five stars filled to `rating` (partial stars clip). Decorative unless `label` is given, which
 * becomes the accessible name ("4.3 out of 5").
 */
export function Stars({
    rating,
    label,
    size = "sm",
    className,
}: {
    rating: number;
    label?: string;
    size?: "sm" | "md" | "lg";
    className?: string;
}) {
    const box = { sm: "size-3.5", md: "size-4.5", lg: "size-6" }[size];
    return (
        <span
            role={label ? "img" : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : true}
            className={cn("inline-flex shrink-0 items-center gap-0.5", className)}
        >
            {starFills(rating).map((fill, i) => (
                <span key={i} className={cn("relative inline-block", box)}>
                    <Star
                        aria-hidden="true"
                        className={cn("absolute inset-0 fill-muted text-border-strong", box)}
                        strokeWidth={1.5}
                    />
                    {fill > 0 ? (
                        <span className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                            <Star aria-hidden="true" className={cn("fill-star text-star", box)} strokeWidth={1.5} />
                        </span>
                    ) : null}
                </span>
            ))}
        </span>
    );
}
