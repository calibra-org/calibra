"use client";

import { useLocale } from "next-intl";

import { formatChipCount } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

export type SegmentTone = "success" | "warning" | "danger" | "info" | "muted";

export interface Segment {
    key: string;
    label: string;
    value: number;
    tone: SegmentTone;
    /** Filtered list behind this segment. */
    href?: string;
}

const BAR: Record<SegmentTone, string> = {
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
    info: "bg-info",
    muted: "bg-muted-foreground/45",
};

/**
 * Segmented distribution: a stacked bar plus a legend that lists **every** segment with its count —
 * zero included, rendered muted — so a band never silently disappears. Bar segments and legend rows
 * both link to the filtered list; the legend (a labelled list) is what assistive tech reads. Each non-zero segment
 * keeps a 3% floor so a single shop in a large fleet is still visible and clickable.
 */
export function DistributionBar({ segments, label }: { segments: Segment[]; label: string }) {
    const locale = useLocale();
    const total = segments.reduce((sum, s) => sum + s.value, 0);
    const visible = segments.filter((s) => s.value > 0);

    return (
        <div className="flex flex-col gap-3">
            <div aria-hidden="true" className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
                {visible.map((segment) => {
                    const style = { flexGrow: Math.max(segment.value, total * 0.03), flexBasis: 0 };
                    const className = cn("h-full transition-opacity first:rounded-s-full last:rounded-e-full", BAR[segment.tone]);
                    return segment.href ? (
                        <Link
                            key={segment.key}
                            href={segment.href}
                            tabIndex={-1}
                            aria-hidden="true"
                            className={cn(className, "hover:opacity-75")}
                            style={style}
                        />
                    ) : (
                        <span key={segment.key} className={className} style={style} />
                    );
                })}
            </div>
            <ul aria-label={label} className="-mx-1.5 flex flex-wrap gap-x-2 gap-y-0.5">
                {segments.map((segment) => {
                    const zero = segment.value === 0;
                    const content = (
                        <>
                            <span
                                className={cn("size-2 shrink-0 rounded-full", zero ? "bg-muted" : BAR[segment.tone])}
                                aria-hidden="true"
                            />
                            <span className="truncate text-muted-foreground">{segment.label}</span>
                            <span
                                className={cn(
                                    "min-w-5 rounded px-1 text-center font-medium tabular-nums",
                                    zero ? "bg-muted text-muted-foreground" : "bg-accent/60 text-foreground",
                                )}
                            >
                                {formatChipCount(segment.value, locale)}
                            </span>
                        </>
                    );
                    const row = "flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm";
                    return (
                        <li key={segment.key}>
                            {segment.href ? (
                                <Link
                                    href={segment.href}
                                    className={cn(
                                        row,
                                        "outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50",
                                    )}
                                >
                                    {content}
                                </Link>
                            ) : (
                                <span className={row}>{content}</span>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
