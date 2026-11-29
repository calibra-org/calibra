"use client";

import { Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { starFills } from "../lib/pdp";

const STAR_BOX = { sm: "size-3.5", md: "size-4.5", lg: "size-6" } as const;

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
    size?: keyof typeof STAR_BOX;
    className?: string;
}) {
    const box = STAR_BOX[size];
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

/**
 * The 1–5 star picker of both review forms (product page and "my reviews"): radio semantics with
 * 44px targets, a prompt above and the chosen score's word under the stars (announced politely).
 * `value` 0 means nothing picked yet.
 */
export function StarPicker({
    value,
    onChange,
    prompt,
    className,
}: {
    value: number;
    onChange: (next: number) => void;
    /** Visible question above the stars; the legend stays "Rating" for assistive tech. */
    prompt?: string;
    className?: string;
}) {
    const t = useTranslations("reviews");
    const tc = useTranslations("bazaar.common");
    const name = useId();
    return (
        <fieldset className={cn("flex flex-col items-center gap-1 rounded-tile bg-muted px-3 py-4", className)}>
            <legend className="sr-only">{t("rating")}</legend>
            {prompt ? (
                <p aria-hidden="true" className="text-body-sm font-bold text-foreground">
                    {prompt}
                </p>
            ) : null}
            <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n} className="grid size-11 cursor-pointer place-items-center">
                        <input
                            type="radio"
                            name={name}
                            value={n}
                            checked={value === n}
                            onChange={() => onChange(n)}
                            className="peer sr-only"
                        />
                        <span className="sr-only">{t("ratingStar", { count: n })}</span>
                        <Star
                            aria-hidden="true"
                            strokeWidth={1.5}
                            className={cn(
                                "size-9 rounded transition-transform peer-focus-visible:outline-2 peer-focus-visible:outline-accent motion-safe:hover:scale-110",
                                n <= value ? "fill-star text-star" : "fill-surface text-border-strong",
                            )}
                        />
                    </label>
                ))}
            </div>
            <p className="h-6 text-body-sm font-medium text-muted-foreground" aria-live="polite">
                {value > 0 ? tc(`ratingWords.${value}`) : ""}
            </p>
        </fieldset>
    );
}
