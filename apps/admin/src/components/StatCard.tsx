import type { Locale } from "@calibra/shared/i18n";
import { useLocale } from "next-intl";
import type { ComponentType, SVGProps } from "react";

import { CardContent, CardRoot } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { TrendingDown, TrendingUp } from "#/icons";
import { formatSignedDelta, roundDelta } from "#/lib/format";
import { cn } from "#/lib/utils";

/**
 * Visual category for the tile — drives the icon-block background + accent colour. Pick the tone
 * that matches the metric's meaning, not its current direction (`returns` is always `danger`
 * even when it's zero; `net_sales` is always `success`).
 */
export type StatCardTone = "default" | "success" | "info" | "warning" | "danger" | "neutral";

export interface StatCardDelta {
    /** Signed change vs the comparison window. Positive renders the up-arrow + green chip. */
    value: number;
    /** `percent` renders `+12.3%`; `absolute` renders `+12` (suited to counts like new customers). */
    unit?: "percent" | "absolute";
    /** Caption next to the chip, e.g. `"vs last week"` / `"از ۳۰ روز پیش"`. */
    comparison: string;
}

interface StatCardProps {
    label: string;
    value: string;
    /**
     * Render a placeholder bar in the value slot instead of `value`. The tile owns this rather than
     * letting callers overlay a skeleton on top of it: a card whose value is still empty is shorter
     * than a loaded one, so an absolutely-positioned overlay lands on the label instead of the
     * value. Dashboard tiles each have their own query, so they need per-tile loading — a
     * whole-card skeleton (what the analytics report rows use) would throw away the label and icon
     * that are already known.
     */
    loading?: boolean;
    delta?: StatCardDelta;
    /**
     * Keep the delta row's height even while there is no delta, so a row of tiles doesn't grow and
     * push the page down when a comparison is switched on (and collapse again when it's switched off).
     */
    reserveDelta?: boolean;
    /** Optional one-line caption rendered under the value (or under the delta when both are set). */
    description?: string;
    icon?: ComponentType<SVGProps<SVGSVGElement>>;
    /** Drives the icon-block colour. Default is the primary brand colour. */
    tone?: StatCardTone;
    className?: string;
}

/**
 * Pair-of-classes lookup for each tone — applied to the colored icon block on the start edge of
 * the card. Uses the design-system semantic tokens (`--primary` / `--success` / `--info` /
 * `--warning` / `--danger`) so dark mode inherits automatically.
 */
const ICON_STYLES: Record<StatCardTone, string> = {
    default: "bg-primary/12 text-primary",
    success: "bg-success/14 text-success",
    info: "bg-info/14 text-info",
    warning: "bg-warning/16 text-warning",
    danger: "bg-danger/14 text-danger",
    neutral: "bg-muted text-muted-foreground",
};

/**
 * Universal KPI tile used across the dashboard and the analytics reports. Horizontal layout: a
 * 36×36 tone-coloured icon block on the start edge, then a stacked content column (label, value,
 * delta pill + comparison, optional description). The tile is its own size container: below 13rem
 * the icon stacks above the content, and the value wraps instead of truncating, so a long toman
 * amount always reads in full. Padding is tight (`p-4`) and the value renders
 * with tabular numerals so a row of tiles always aligns. `h-full` lets a grid row of cards
 * equalize on the tallest sibling (a tile with a description doesn't make every other tile
 * shorter).
 */
export function StatCard({
    label,
    value,
    loading = false,
    delta,
    reserveDelta = false,
    description,
    icon: Icon,
    tone = "default",
    className,
}: StatCardProps) {
    const locale = useLocale() as Locale;
    const unit = delta?.unit ?? "percent";
    /** Round first so the arrow and the chip agree: a −0.04% change reads as a flat `0.0%`, not a red arrow on zero. */
    const shownDelta = roundDelta(delta?.value ?? 0, unit);
    const trendingUp = shownDelta >= 0;
    const TrendIcon = trendingUp ? TrendingUp : TrendingDown;
    const formattedDelta = delta ? formatSignedDelta(shownDelta, locale, unit) : null;

    return (
        <CardRoot className={cn("@container h-full gap-0 overflow-hidden p-0", className)}>
            <CardContent className="flex items-start gap-3 p-4 @max-[13rem]:flex-col @max-[13rem]:gap-2">
                {Icon !== undefined && (
                    <div className={cn("grid size-9 shrink-0 place-items-center rounded-md", ICON_STYLES[tone])}>
                        <Icon className="size-4" aria-hidden="true" />
                    </div>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-medium text-[0.7rem] text-muted-foreground uppercase tracking-wide">{label}</span>
                    {loading ? (
                        /** Occupies the value line box exactly (0.1875 + 1 + 0.1875 = 1.375rem = text-base × leading-snug), so a tile is the same height loading and loaded. */
                        <Skeleton className="my-[0.1875rem] h-4 w-20" />
                    ) : (
                        <span className="text-pretty break-words font-semibold text-base text-foreground tabular-nums leading-snug tracking-tight">
                            {value}
                        </span>
                    )}
                    {delta !== undefined && (
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                            <span
                                className={cn(
                                    "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium",
                                    trendingUp ? "bg-success/10 text-success" : "bg-danger/10 text-danger",
                                )}
                            >
                                <TrendIcon className="size-3" aria-hidden="true" />
                                <span className="tabular-nums">{formattedDelta}</span>
                            </span>
                            <span className="truncate text-muted-foreground">{delta.comparison}</span>
                        </div>
                    )}
                    {delta === undefined && reserveDelta && (
                        <div aria-hidden="true" className="invisible mt-0.5 flex items-center text-xs">
                            <span className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5">
                                <span className="size-3" />
                                {"\u00a0"}
                            </span>
                        </div>
                    )}
                    {description !== undefined && (
                        <span className="mt-0.5 text-muted-foreground text-xs leading-snug">{description}</span>
                    )}
                </div>
            </CardContent>
        </CardRoot>
    );
}
