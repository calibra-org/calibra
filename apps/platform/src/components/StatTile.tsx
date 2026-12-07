"use client";

import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useLocale } from "next-intl";
import { type ReactNode, useEffect } from "react";

import { Sparkline } from "#/components/Sparkline";
import { type LucideIcon, TrendingDown, TrendingUp } from "#/icons";
import { percentSign } from "#/lib/format";
import { RouteLink } from "#/lib/i18n/english-scope";
import { cn } from "#/lib/utils";

/**
 * Animated numeric readout — counts up from zero on mount, springs between values on refetch. It is
 * only mounted for a non-zero target, so frames that round to zero show the first step instead: the
 * zero readout (`صفر` under `fa`) must never flash ahead of a real count.
 */
function CountUpValue({ to, format }: { to: number; format: (n: number) => string }) {
    const reduce = useReducedMotion();
    const motionValue = useMotionValue(reduce ? to : 0);
    const spring = useSpring(motionValue, reduce ? { duration: 0 } : { stiffness: 90, damping: 18, mass: 0.6 });
    const step = Math.sign(to);
    const display = useTransform(spring, (latest) => format(Math.round(latest) || step));

    useEffect(() => {
        motionValue.set(to);
    }, [to, motionValue]);

    return <motion.span>{display}</motion.span>;
}

/** The tile's readout: the static value, or the count-up (a zero target renders statically — nothing to count). */
function TileValue({ value, countUp }: Pick<StatTileProps, "value" | "countUp">) {
    if (!countUp) return <>{value}</>;
    if (countUp.to === 0) return <>{countUp.format(0)}</>;
    return <CountUpValue to={countUp.to} format={countUp.format} />;
}

interface TrendDelta {
    /** Signed percentage change. Positive renders ▲ + success, negative ▼ + danger, zero is neutral. */
    value: number;
    /** Optional context, e.g. "vs prev 7d". */
    label?: string;
    /** Display string for the percentage (localized digits); defaults to the raw number. */
    display?: string;
}

/** `accent` = the hero metric; `danger` / `warning` = the metric itself is a problem right now. */
export type StatTone = "default" | "accent" | "danger" | "warning";

export interface StatTileProps {
    label: string;
    /** Static value. Ignored when `countUp` is provided. */
    value?: ReactNode;
    /** Animated numeric value with its own formatter (count-up on mount). */
    countUp?: { to: number; format: (n: number) => string };
    /** One-line context under the value (truncates; never wraps the tile taller). */
    sub?: ReactNode;
    icon: LucideIcon;
    trend?: TrendDelta;
    /** Inline sparkline series (oldest → newest); sits beside the value so it never changes height. */
    spark?: number[];
    tone?: StatTone;
    /** Zero / no data: the value drops to a smaller, muted, regular-weight line so an all-zero row doesn't shout. */
    empty?: boolean;
    /** Makes the whole tile a link (filtered list behind the number). */
    href?: string;
    className?: string;
}

const CHIP: Record<StatTone, string> = {
    default: "bg-muted text-muted-foreground",
    accent: "bg-accent-subtle text-accent-subtle-foreground",
    danger: "bg-danger-subtle text-danger",
    warning: "bg-warning-subtle text-warning",
};

const VALUE: Record<StatTone, string> = {
    default: "text-foreground",
    accent: "text-foreground",
    danger: "text-danger",
    warning: "text-warning",
};

/**
 * The console's one KPI tile. Every tile has the same anatomy and the same height: a tinted icon
 * chip + label, the value (count-up or static) with an optional sparkline beside it, and a single
 * truncating context line (trend delta or `sub`). Empty values render muted, problem values take
 * the tone colour, and `href` turns the tile into a link to the list behind the number.
 */
export function StatTile({
    label,
    value,
    countUp,
    sub,
    icon: Icon,
    trend,
    spark,
    tone = "default",
    empty = false,
    href,
    className,
}: StatTileProps) {
    const locale = useLocale();
    const trendUp = trend !== undefined && trend.value > 0;
    const trendDown = trend !== undefined && trend.value < 0;
    const TrendIcon = trendUp ? TrendingUp : TrendingDown;
    const effectiveTone = empty && tone !== "accent" ? "default" : tone;
    /** The full readout as plain text, so a value the tile has to truncate is still one hover away. */
    const fullValue = countUp
        ? countUp.format(countUp.to)
        : typeof value === "string" || typeof value === "number"
          ? String(value)
          : undefined;

    const tile = (
        <div
            className={cn(
                "mission-panel @container flex h-full min-h-[8.375rem] flex-col gap-3 p-4",
                tone === "accent" && "mission-panel-accent",
                href && "transition-colors group-hover:border-border group-hover:bg-accent",
                className,
            )}
        >
            <div className="flex items-center gap-2.5">
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-md", CHIP[effectiveTone])}>
                    <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="truncate font-medium text-muted-foreground text-xs">{label}</span>
            </div>
            <div className="mt-auto flex h-8 items-end justify-between gap-3">
                <span
                    title={fullValue}
                    className={cn(
                        "min-w-0 truncate tabular-nums leading-none",
                        empty
                            ? "font-normal text-base text-muted-foreground"
                            : cn("font-semibold text-lg @[12rem]:text-xl @[15rem]:text-2xl", VALUE[effectiveTone]),
                    )}
                >
                    <TileValue value={value} countUp={countUp} />
                </span>
                {spark && spark.length > 1 && spark.some((v) => v > 0) ? (
                    <Sparkline
                        data={spark}
                        width={84}
                        height={28}
                        strokeClass={tone === "accent" ? "stroke-hero-accent" : "stroke-sparkline"}
                        className="hidden shrink-0 @[17rem]:block"
                    />
                ) : null}
            </div>
            <div className="flex h-4 min-w-0 items-center gap-1 text-muted-foreground text-xs">
                {trend !== undefined ? (
                    <>
                        <span
                            className={cn(
                                "inline-flex shrink-0 items-center gap-0.5 font-medium tabular-nums",
                                trendUp && "text-positive",
                                trendDown && "text-negative",
                            )}
                        >
                            {trendUp || trendDown ? <TrendIcon className="size-3.5" aria-hidden="true" /> : null}
                            <bdi dir="ltr">
                                {trend.value > 0 ? "+" : ""}
                                {trend.display ?? trend.value}
                                {percentSign(locale)}
                            </bdi>
                        </span>
                        {trend.label ? <span className="truncate">{trend.label}</span> : null}
                    </>
                ) : sub ? (
                    <span className="truncate">{sub}</span>
                ) : null}
            </div>
        </div>
    );

    if (!href) return tile;
    return (
        <RouteLink href={href} className="group block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {tile}
        </RouteLink>
    );
}

/** Responsive KPI grid: 2 → 3 → 6 columns, equal-height rows. */
export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn("grid auto-rows-fr grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6", className)}>{children}</div>;
}
