"use client";

import type { Locale } from "@raayti/shared/i18n";
import { type ReactNode, useState } from "react";

import { formatDate, formatDateTime, formatRelativeDay, formatTime } from "#/lib/format";
import { cn } from "#/lib/utils";

import { CellStack, MutedEmpty } from "./shared";
import { deadlineTone, type DeadlineTone } from "./tones";

export interface DataGridCellDateProps {
    value: Date | string | null | undefined;
    locale: Locale;
    /**
     * `timeline` (default): created / updated, muted and never toned. `deadline`: expiry, deal end,
     * foreground, warning at 7 days or less and danger once passed.
     */
    kind?: "timeline" | "deadline";
    /** Relative within ±7 days («امروز», «۳ روز پیش», «۵ روز دیگر»), absolute Jalali beyond. Default `true`. */
    relative?: boolean;
    /** Two lines: the day over the time («امروز» over «۱۴:۱۶»). */
    withTime?: boolean;
    /** A muted second line instead of the time (a range, a note). */
    secondary?: ReactNode;
    /** When the top line is relative, put the absolute date under it («۵ روز دیگر» over «۱۴۰۵/۰۹/۱۶»). */
    absoluteBelow?: boolean;
    /** The row's status pill already says the deadline passed: the date stays quiet (signalled once). */
    signalledElsewhere?: boolean;
    /**
     * The deadline tone the row already resolved (`null` = quiet), for grids that ration accents
     * across the row. Omit to let the cell compute it.
     */
    tone?: DeadlineTone;
    /** Clock override for tests and stable fixtures. */
    now?: Date;
}

/**
 * Kind 8, the date (v2): a `<time>` whose `title` holds the full date and time, relative for recent
 * days and absolute otherwise, toned only as a deadline.
 */
export function DataGridCellDate({
    value,
    locale,
    kind = "timeline",
    relative = true,
    withTime = false,
    secondary,
    signalledElsewhere = false,
    absoluteBelow = false,
    tone: resolvedTone,
    now,
}: DataGridCellDateProps) {
    /** The clock is read once per mount, so a re-render never shifts «امروز» under the operator. */
    const [mountedAt] = useState(() => new Date());
    if (value === null || value === undefined || value === "") return <MutedEmpty />;
    const iso = value instanceof Date ? value.toISOString() : value;
    const reference = now ?? mountedAt;
    const relativeDay = relative ? formatRelativeDay(iso, locale, reference) : null;
    const absolute = formatDate(iso, locale);
    const day = relativeDay ?? absolute;
    const computed = kind === "deadline" ? deadlineTone(iso, reference, { signalledElsewhere }) : null;
    const tone = kind === "deadline" && resolvedTone !== undefined ? resolvedTone : computed;
    const top = (
        <time
            dateTime={iso}
            title={formatDateTime(iso, locale)}
            data-tone={tone ?? undefined}
            className={cn(
                "truncate text-ui tabular-nums",
                kind === "timeline" && "text-muted-foreground",
                kind === "deadline" && tone === null && (signalledElsewhere ? "text-muted-foreground" : "text-foreground"),
                tone === "warning" && "text-warning",
                tone === "danger" && "text-danger",
            )}
        >
            {day}
        </time>
    );
    const second = secondDateLine({
        iso,
        locale,
        withTime,
        absoluteBelow,
        relativeShown: relativeDay !== null,
        absolute,
        secondary,
    });
    if (second === undefined || second === null) return top;
    return <CellStack primary={top} secondary={second} />;
}
DataGridCellDate.displayName = "DataGridCellDate";

/** Which second line a date cell shows: the time, the absolute date under a relative one, or the caller's. */
function secondDateLine(args: {
    iso: string;
    locale: Locale;
    withTime: boolean;
    absoluteBelow: boolean;
    relativeShown: boolean;
    absolute: string;
    secondary: ReactNode;
}): ReactNode {
    if (args.withTime) return formatTime(args.iso, args.locale);
    if (args.absoluteBelow && args.relativeShown) return args.absolute;
    return args.secondary;
}
