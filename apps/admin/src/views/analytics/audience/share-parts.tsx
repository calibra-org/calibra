"use client";

import { useTranslations } from "next-intl";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "#/components/ui/tooltip";
import { BarChart3, Table } from "#/icons";
import { cn } from "#/lib/utils";

import { roundedShares } from "./audience-lib";

export interface ShareSegment {
    key: string;
    label: string;
    value: number;
    color: string;
    icon?: ComponentType<SVGProps<SVGSVGElement>>;
    /** Tooltip body (the readout on hover / focus). */
    detail: ReactNode;
}

/**
 * A part-to-whole bar (dataviz "segmented bar"): one block per part, a 2px card-coloured gap
 * between blocks, rounded outer ends. `tall` (24px — never a 48px solid block, spec §6.5) prints each part's share inside its block when it fits
 * (≥ 12% wide; white ink — every Audience fill takes white per the palette); `thin` prints nothing,
 * for use beside a list that already states the figures. Each block is a Base UI tooltip trigger
 * (a real button), so the same readout is reachable by hover and by keyboard focus.
 */
export function ShareBar({
    segments,
    variant = "tall",
    label,
    formatShare,
}: {
    segments: ShareSegment[];
    variant?: "tall" | "thin";
    label: string;
    formatShare: (percent: number) => string;
}) {
    const percents = roundedShares(segments.map((segment) => segment.value));
    const visible = segments
        .map((segment, index) => ({ segment, percent: percents[index]! }))
        .filter(({ percent }) => percent > 0);
    return (
        <TooltipProvider>
            <fieldset
                aria-label={label}
                className={cn(
                    "m-0 flex w-full min-w-0 gap-0.5 overflow-hidden border-0 p-0",
                    variant === "tall" ? "h-6 rounded-md" : "h-2 rounded-full",
                )}
            >
                {visible.length === 0 ? <div className="size-full rounded-[inherit] bg-muted" /> : null}
                {visible.map(({ segment, percent }) => (
                    <Tooltip key={segment.key}>
                        <TooltipTrigger
                            render={(props) => (
                                <button
                                    type="button"
                                    {...props}
                                    aria-label={`${segment.label} ${formatShare(percent)}`}
                                    style={{ flexGrow: percent, flexBasis: 0, background: segment.color }}
                                    className="flex min-w-1 items-center justify-center gap-1 overflow-hidden font-medium text-(color:--chart-ink-on-fill) text-meta tabular-nums outline-none transition-[filter] first:rounded-s-[inherit] last:rounded-e-[inherit] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                                >
                                    {variant === "tall" && percent >= 12 ? (
                                        <>
                                            {segment.icon ? (
                                                <segment.icon className="size-3.5 shrink-0" aria-hidden="true" />
                                            ) : null}
                                            <span className="truncate">{formatShare(percent)}</span>
                                        </>
                                    ) : null}
                                </button>
                            )}
                        />
                        <TooltipContent>{segment.detail}</TooltipContent>
                    </Tooltip>
                ))}
            </fieldset>
        </TooltipProvider>
    );
}

/** A legend swatch: a small rounded square in the series colour (the mark beside the text carries identity). */
export function Swatch({ color, className }: { color: string; className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", className)}
            style={{ background: color }}
        />
    );
}

export type ViewMode = "chart" | "table";

/**
 * Chart ↔ table switch for a chart card (dataviz: every chart has a table-view twin). Built on the
 * panel-kit SegmentedControl (Base UI radio group): one tab stop, arrow keys, RTL-aware.
 */
export function ViewToggle({ value, onChange }: { value: ViewMode; onChange: (next: ViewMode) => void }) {
    const t = useTranslations("Analytics.audience.view");
    return (
        <SegmentedControl aria-label={t("label")} value={value} onValueChange={onChange}>
            <SegmentedControlItem value="chart" aria-label={t("chart")}>
                <BarChart3 className="size-3.5" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">{t("chart")}</span>
            </SegmentedControlItem>
            <SegmentedControlItem value="table" aria-label={t("table")}>
                <Table className="size-3.5" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">{t("table")}</span>
            </SegmentedControlItem>
        </SegmentedControl>
    );
}

export interface RankedRow {
    key: string;
    label: string;
    share: number;
    detail: ReactNode;
    icon?: ComponentType<SVGProps<SVGSVGElement>>;
}

/**
 * Ranked horizontal bars (dataviz part-to-whole for > 3 parts or close values): one row per value,
 * largest first, one hue, the share printed at the row's end so no value hides behind a hover.
 * Bars share one baseline and scale to the largest row. Rows are Base UI tooltip triggers for the
 * secondary figures (visits, conversion, bounce).
 */
export function RankedBars({
    rows,
    formatShare,
    emptyLabel,
}: {
    rows: RankedRow[];
    formatShare: (share: number) => string;
    emptyLabel: string;
}) {
    const max = Math.max(...rows.map((row) => row.share), 0);
    if (rows.length === 0 || max === 0) {
        return <p className="py-6 text-center text-muted-foreground text-ui">{emptyLabel}</p>;
    }
    return (
        <TooltipProvider>
            <ul className="flex flex-col gap-1">
                {rows.map((row) => (
                    <li key={row.key}>
                        <Tooltip>
                            <TooltipTrigger
                                render={(props) => (
                                    <button
                                        type="button"
                                        {...props}
                                        className="group flex w-full flex-col gap-1.5 rounded-md px-2 py-1.5 text-start outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <span className="flex w-full items-center justify-between gap-3 text-ui">
                                            <span className="flex min-w-0 items-center gap-2">
                                                {row.icon ? (
                                                    <row.icon
                                                        className="size-3.5 shrink-0 text-muted-foreground"
                                                        aria-hidden="true"
                                                    />
                                                ) : null}
                                                <bdi className="truncate">{row.label}</bdi>
                                            </span>
                                            <span className="shrink-0 font-medium tabular-nums">{formatShare(row.share)}</span>
                                        </span>
                                        <span className="block h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                            <span
                                                className="block h-full rounded-full bg-chart-1 transition-[width] duration-(--duration-regular)"
                                                style={{ width: `${Math.max(1.5, (row.share / max) * 100)}%` }}
                                            />
                                        </span>
                                    </button>
                                )}
                            />
                            <TooltipContent>{row.detail}</TooltipContent>
                        </Tooltip>
                    </li>
                ))}
            </ul>
        </TooltipProvider>
    );
}
