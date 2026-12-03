import type { Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { CardContent, CardRoot } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { TrendingDown, TrendingUp } from "#/icons";
import { formatSignedDelta, roundDelta } from "#/lib/format";
import { cn } from "#/lib/utils";

/**
 * The metric's category. Kept for call-site compatibility: tiles no longer colour an icon chip by
 * it (spec §6.5 — no rainbow icon chips); the icon renders muted at the inline end instead.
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
    /**
     * A small trend line (the dashboard's 72×24 `Sparkline`) at the inline end of the third line,
     * beside the delta or the `context`. The line then keeps the sparkline's height.
     */
    chart?: ReactNode;
    /** A node in the delta's place on the third line when there is no comparison: a status chip, a skeleton. */
    context?: ReactNode;
    /** The metric's category (kept for call sites; no longer colours anything). */
    tone?: StatCardTone;
    className?: string;
}

/** A money string's trailing currency word ("۱۲۳٬۰۰۰ تومان" → "تومان"), shown smaller so the figure leads. */
const TRAILING_UNIT = /^(.*[\d\u0660-\u0669\u06F0-\u06F9])\s+([^\d\u0660-\u0669\u06F0-\u06F9]+)$/u;

/**
 * Universal KPI tile used across the dashboard and the analytics reports (design-system spec §6.5):
 * a `text-meta` label with an optional 16px muted icon in a neutral 28px `bg-inset` chip at the
 * inline end, the value in `text-kpi` tabular numerals (a currency word after it drops to
 * `text-meta`, so the figure leads), then the delta in the positive / negative tone beside its
 * comparison. The third line is always there: the delta, the `description` context in
 * `text-faint`, or an invisible spacer, so every tile in a row has the same three lines. No toned
 * icon chip and no pill behind the delta. `h-full` lets a grid row of tiles equalize on the tallest sibling, and the value
 * wraps instead of truncating, so a long toman amount always reads in full.
 */
export function StatCard({
    label,
    value,
    loading = false,
    delta,
    reserveDelta = false,
    description,
    icon: Icon,
    chart,
    context,
    className,
}: StatCardProps) {
    const locale = useLocale() as Locale;
    const unit = delta?.unit ?? "percent";
    /** Round first so the arrow and the delta agree: a −0.04% change reads as a flat `0.0%`, not a red arrow on zero. */
    const shownDelta = roundDelta(delta?.value ?? 0, unit);
    const trendingUp = shownDelta >= 0;
    const TrendIcon = trendingUp ? TrendingUp : TrendingDown;
    const formattedDelta = delta ? formatSignedDelta(shownDelta, locale, unit) : null;

    const unitMatch = TRAILING_UNIT.exec(value);

    return (
        <CardRoot className={cn("h-full gap-0 overflow-hidden p-0", className)}>
            <CardContent className="flex flex-col gap-1 p-4">
                <div className="flex min-w-0 items-start justify-between gap-2">
                    <span className="truncate pt-0.5 font-medium text-meta text-muted-foreground">{label}</span>
                    {Icon !== undefined && (
                        <span className="-mb-2 grid size-7 shrink-0 place-items-center rounded-md bg-inset">
                            <Icon className="size-4 text-faint" aria-hidden="true" />
                        </span>
                    )}
                </div>
                {loading ? (
                    /** Holds the value's exact line box (`h-lh` of `text-kpi`), so a tile is the same height loading and loaded. */
                    <span className="flex h-[1lh] items-center text-kpi">
                        <Skeleton className="h-5 w-24" />
                    </span>
                ) : (
                    <span className="text-pretty break-words font-semibold text-foreground-heading text-kpi tabular-nums">
                        {unitMatch === null ? (
                            value
                        ) : (
                            <>
                                {unitMatch[1]}{" "}
                                {/** The space is the wrap point: a narrow tile drops the whole word, never splits it. */}
                                <span className="whitespace-nowrap font-medium text-meta text-muted-foreground">
                                    {unitMatch[2]}
                                </span>
                            </>
                        )}
                    </span>
                )}
                {(delta !== undefined || context !== undefined || chart !== undefined) && (
                    <div className={cn("flex min-w-0 items-center gap-1.5 text-meta", chart !== undefined && "mt-1.5 min-h-6")}>
                        {delta !== undefined ? (
                            <>
                                <span
                                    className={cn(
                                        "inline-flex shrink-0 items-center gap-0.5 font-medium",
                                        trendingUp ? "text-positive" : "text-negative",
                                    )}
                                >
                                    <TrendIcon className="size-3" aria-hidden="true" />
                                    <span className="tabular-nums">{formattedDelta}</span>
                                </span>
                                <span className="truncate text-faint">{delta.comparison}</span>
                            </>
                        ) : (
                            context
                        )}
                        {chart !== undefined && <span className="ms-auto flex shrink-0">{chart}</span>}
                    </div>
                )}
                {delta === undefined &&
                    context === undefined &&
                    chart === undefined &&
                    (reserveDelta || description === undefined) && (
                        <div aria-hidden="true" className="invisible text-meta">
                            {"\u00a0"}
                        </div>
                    )}
                {description !== undefined && <span className="truncate text-faint text-meta">{description}</span>}
            </CardContent>
        </CardRoot>
    );
}
