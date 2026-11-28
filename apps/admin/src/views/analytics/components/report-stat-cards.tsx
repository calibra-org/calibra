"use client";

import type { ComponentType, SVGProps } from "react";

import { StatCard, type StatCardTone } from "#/components/StatCard";
import { CardRoot } from "#/components/ui/card";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

import type { ReportErrorProps } from "../lib/report-query-error";

import { ReportErrorState } from "./report-error";

export interface ReportStat {
    label: string;
    value: string;
    delta?: { value: number; comparison: string };
    description?: string;
    icon?: ComponentType<SVGProps<SVGSVGElement>>;
    /** Drives the icon-block colour so each metric is visually distinct on a row of tiles. */
    tone?: StatCardTone;
    /** When set, the tile becomes a deep-link into the matching report (Overview pattern). */
    href?: string;
}

/**
 * Column counts keyed on the report column's width (container queries), not the viewport: the
 * sidebar eats ~16rem, so a viewport breakpoint put five or seven tiles into a column too narrow for
 * a money value and truncated every number. A tile needs ~15rem (icon + padding + a full amount).
 *
 * Odd counts never leave a hole in the last row: the trailing tiles span the leftover columns
 * (5 tiles read 3 + 2 on a 6-track grid, 7 read 4 + 3 on a 12-track grid).
 */
const COLS: Record<number, string> = {
    2: "@lg:grid-cols-2",
    3: "@3xl:grid-cols-3",
    4: "@lg:grid-cols-2 @5xl:grid-cols-4",
    5: "@lg:grid-cols-2 @lg:[&>*:last-child]:col-span-2 @3xl:grid-cols-6 @3xl:[&>*]:col-span-2 @3xl:[&>*:nth-last-child(-n+2)]:col-span-3",
    7: "@lg:grid-cols-2 @lg:[&>*:last-child]:col-span-2 @3xl:grid-cols-3 @3xl:[&>*:last-child]:col-span-3 @5xl:grid-cols-12 @5xl:[&>*]:col-span-3 @5xl:[&>*:nth-last-child(-n+3)]:col-span-4",
};

/**
 * A responsive grid of KPI tiles. Every tile reserves its delta row, so toggling the comparison never
 * reflows the page. A failed load replaces the whole row with one error card, never a row of zeros.
 */
export function ReportStatCards({
    items,
    isLoading,
    columns,
    isError,
    onRetry,
    isRetrying,
}: { items: ReportStat[]; isLoading?: boolean; columns?: number } & ReportErrorProps) {
    const colClass = COLS[columns ?? items.length] ?? COLS[4];
    if (isError) {
        return (
            <CardRoot className="gap-0 p-0">
                <ReportErrorState onRetry={onRetry} isRetrying={isRetrying} className="min-h-24" />
            </CardRoot>
        );
    }
    if (isLoading) {
        /**
         * Loading tiles are the real tiles in their loading state (label + icon are already known), so
         * the row keeps its exact height when the numbers land instead of jumping from a skeleton block.
         */
        return (
            <div className="@container">
                <div className={cn("grid grid-cols-1 gap-3", colClass)} aria-busy="true">
                    {items.map((item) => (
                        <StatCard
                            key={item.label}
                            label={item.label}
                            value=""
                            loading
                            reserveDelta
                            icon={item.icon}
                            tone={item.tone}
                        />
                    ))}
                </div>
            </div>
        );
    }
    return (
        <div className="@container">
            <div className={cn("grid grid-cols-1 gap-3", colClass)}>
                {items.map((item) =>
                    item.href ? (
                        <Link
                            key={item.label}
                            href={item.href as never}
                            className="block h-full rounded-lg outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <StatCard
                                label={item.label}
                                value={item.value}
                                delta={item.delta}
                                reserveDelta
                                description={item.description}
                                icon={item.icon}
                                tone={item.tone}
                            />
                        </Link>
                    ) : (
                        <StatCard
                            key={item.label}
                            label={item.label}
                            value={item.value}
                            delta={item.delta}
                            reserveDelta
                            description={item.description}
                            icon={item.icon}
                            tone={item.tone}
                        />
                    ),
                )}
            </div>
        </div>
    );
}

/** Build a StatCard delta from a current/prior pair, or `undefined` when there's no comparison. */
export function buildDelta(current: number, prior: number | undefined, comparison: string): ReportStat["delta"] {
    if (prior === undefined) return undefined;
    if (prior === 0) return { value: current === 0 ? 0 : 100, comparison };
    return { value: Math.round(((current - prior) / prior) * 1000) / 10, comparison };
}
