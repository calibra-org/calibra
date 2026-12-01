import type { Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";
import type { ComponentType, SVGProps } from "react";

import { CardContent, CardRoot } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { TrendingDown, TrendingUp } from "#/icons";
import { formatSignedDelta, roundDelta } from "#/lib/format";
import { cn } from "#/lib/utils";

/** The metric's meaning category. Retained for call-site compatibility; the tile renders every tone the same quiet way. */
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
    /**
     * @deprecated The tile no longer colours its icon (spec §6.5: no rainbow icon chips). Kept so the
     * analytics call sites that still pass it keep compiling.
     */
    tone?: StatCardTone;
    className?: string;
}

/**
 * The universal KPI tile (design-system spec §6.5) used across the dashboard, the analytics reports and
 * customer detail: a `text-meta` muted label, the value in `text-kpi` heading ink with tabular numerals,
 * and a `text-meta` delta in the success / danger tone with a 12px arrow. The icon is optional, 16px,
 * muted, at the inline end — never a coloured chip, so a row of tiles stays calm (`tone` is kept for
 * call-site compatibility and no longer colours anything). The value wraps instead of truncating, so a
 * long toman amount always reads in full; `h-full` lets a grid row equalize on its tallest tile.
 */
export function StatCard({
    label,
    value,
    loading = false,
    delta,
    reserveDelta = false,
    description,
    icon: Icon,
    className,
}: StatCardProps) {
    const locale = useLocale() as Locale;
    const unit = delta?.unit ?? "percent";
    /** Round first so the arrow and the delta agree: a −0.04% change reads as a flat `0.0%`, not a red arrow on zero. */
    const shownDelta = roundDelta(delta?.value ?? 0, unit);
    const trendingUp = shownDelta >= 0;
    const TrendIcon = trendingUp ? TrendingUp : TrendingDown;
    const formattedDelta = delta ? formatSignedDelta(shownDelta, locale, unit) : null;

    return (
        <CardRoot className={cn("h-full gap-0 overflow-hidden p-0", className)}>
            <CardContent className="flex flex-col gap-1 p-4">
                <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 font-medium text-meta text-muted-foreground">{label}</span>
                    {Icon !== undefined && <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                </div>
                {loading ? (
                    /** Occupies exactly one `text-kpi` line box, so a tile is the same height loading and loaded. */
                    <span className="flex h-[1lh] items-center text-kpi">
                        <Skeleton className="h-5 w-24" />
                    </span>
                ) : (
                    <span className="text-pretty break-words font-semibold text-foreground-heading text-kpi tabular-nums">
                        {value}
                    </span>
                )}
                {delta !== undefined && (
                    <div className="flex items-center gap-1.5 text-meta">
                        <span
                            className={cn(
                                "inline-flex items-center gap-0.5 font-medium",
                                trendingUp ? "text-success" : "text-danger",
                            )}
                        >
                            <TrendIcon className="size-3" aria-hidden="true" />
                            <span className="tabular-nums">{formattedDelta}</span>
                        </span>
                        <span className="truncate text-muted-foreground">{delta.comparison}</span>
                    </div>
                )}
                {delta === undefined && reserveDelta && (
                    <div aria-hidden="true" className="invisible flex items-center text-meta">
                        {"\u00a0"}
                    </div>
                )}
                {description !== undefined && <span className="text-meta text-muted-foreground">{description}</span>}
            </CardContent>
        </CardRoot>
    );
}
