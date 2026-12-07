"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";

import { levelOf } from "#/components/charts/severity";
import { SeverityMarker } from "#/components/charts/SeverityMarker";
import { type PillTone, StatusPill } from "#/components/StatusPill";
import {
    TABLE_HEAD_TRIGGER_CLASS,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    tableSortGlyphClass,
} from "#/components/ui/table";
import { ChevronDown, ChevronsUpDown, ChevronUp } from "#/icons";
import type { InfraLevel, InfraThreshold } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * Monitoring pieces the English-only Infrastructure page shares with the shop page's Usage and
 * Speed tabs (which follow the console's locale). They read the `Monitoring` namespace, which both
 * catalogs carry; Infrastructure-only copy lives in `Infra` (English only) and in `primitives.tsx`.
 */

export const LEVEL_TONE: Record<InfraLevel, PillTone> = {
    ok: "success",
    warning: "warning",
    critical: "danger",
    unknown: "neutral",
};

/** Status pill for a monitoring level, with the level spelled out (never colour alone). */
export function LevelPill({ level, children }: { level: InfraLevel; children?: ReactNode }) {
    const t = useTranslations("Monitoring");
    return <StatusPill tone={LEVEL_TONE[level]}>{children ?? t(`level.${level}`)}</StatusPill>;
}

/** A graded figure: the value in text ink, plus the status shape + word when it is past a threshold. */
export function GradedValue({ text, value, band }: { text: string; value: number | null; band: InfraThreshold | undefined }) {
    const t = useTranslations("Monitoring");
    const level = levelOf(value, band);
    const flagged = level === "warning" || level === "critical";
    return (
        <span className="inline-flex items-center justify-end gap-1.5">
            {flagged ? (
                <span
                    className={cn(
                        "inline-flex items-center gap-1 text-xs",
                        level === "critical" ? "text-danger" : "text-warning",
                    )}
                >
                    <SeverityMarker level={level} className="size-2.5" />
                    <span className="sr-only">{t(`level.${level}`)}</span>
                </span>
            ) : null}
            <span className={cn(flagged && "font-medium")}>{text}</span>
        </span>
    );
}

const BAR_FILL: Record<InfraLevel, string> = {
    ok: "bg-success",
    warning: "bg-warning",
    critical: "bg-danger",
    unknown: "bg-muted-foreground",
};

/**
 * Thin usage bar (0–1) coloured by level. Decorative: every call site prints the same figure as
 * text beside it, so the bar is hidden from assistive tech instead of duplicating the number.
 */
export function UsageBar({ ratio, level, className }: { ratio: number; level: InfraLevel; className?: string }) {
    return (
        <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)} aria-hidden="true">
            <div
                className={cn("h-full rounded-full", BAR_FILL[level])}
                style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
            />
        </div>
    );
}

export interface Column<T> {
    key: string;
    header: ReactNode;
    cell: (row: T) => ReactNode;
    /** Present = sortable by this value (`null` sorts last in both directions). */
    sortValue?: (row: T) => number | string | null;
    /** Classes for the header and body cells (widths, `min-w-*`). */
    className?: string;
    /** Numeric columns align to the end, use tabular figures, and sort descending first. */
    numeric?: boolean;
    /** Header tooltip that explains the column (`Net I/O` → "received / sent since start"). */
    hint?: string;
}

type Sort = { key: string; dir: "asc" | "desc" };

function compare(a: number | string | null, b: number | string | null): number {
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    if (typeof a === "number" && typeof b === "number") return a - b;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/**
 * Small client-side sortable table (lists here are bounded server-side, ≤ 50 rows). A sortable
 * header is a real button, so Tab reaches it and Enter / Space sort; `aria-sort` names the active
 * column. With `pin`, rows of a lower rank stay above the rest whatever the column sort, so
 * problems never sink out of view. Scrolls horizontally on narrow screens.
 */
export function SortableTable<T>({
    columns,
    rows,
    rowKey,
    initialSort,
    empty,
    label,
    pin,
    rowClassName,
}: {
    columns: Column<T>[];
    rows: T[];
    rowKey: (row: T) => string;
    initialSort?: Sort;
    empty?: ReactNode;
    label: string;
    /** Sort rank applied before the column sort (lower first), e.g. 0 for a failing row, 1 otherwise. */
    pin?: (row: T) => number;
    rowClassName?: (row: T) => string | undefined;
}) {
    const [sort, setSort] = useState<Sort | null>(initialSort ?? null);
    const sorted = useMemo(() => {
        const col = sort ? columns.find((c) => c.key === sort.key) : undefined;
        const get = col?.sortValue;
        if (!get && !pin) return rows;
        return [...rows].sort((a, b) => {
            if (pin) {
                const ranked = pin(a) - pin(b);
                if (ranked !== 0) return ranked;
            }
            if (!get || !sort) return 0;
            const va = get(a);
            const vb = get(b);
            if (va === null || vb === null) return compare(va, vb);
            const cmp = compare(va, vb);
            return sort.dir === "asc" ? cmp : -cmp;
        });
    }, [rows, sort, columns, pin]);

    if (rows.length === 0 && empty) return <div className="p-4">{empty}</div>;

    return (
        <div className="overflow-x-auto">
            <Table aria-label={label}>
                <TableHeader>
                    <TableRow className="h-auto hover:bg-transparent">
                        {columns.map((col) => {
                            const active = sort?.key === col.key;
                            const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ChevronUp : ChevronDown;
                            return (
                                <TableHead
                                    key={col.key}
                                    className={cn(col.numeric && "text-end", col.className)}
                                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                                    title={col.hint}
                                >
                                    {col.sortValue ? (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSort((cur) =>
                                                    cur?.key === col.key
                                                        ? { key: col.key, dir: cur.dir === "asc" ? "desc" : "asc" }
                                                        : { key: col.key, dir: col.numeric ? "desc" : "asc" },
                                                )
                                            }
                                            data-table-head-trigger=""
                                            className={cn(TABLE_HEAD_TRIGGER_CLASS, active && "text-foreground")}
                                        >
                                            {col.header}
                                            <Icon className={tableSortGlyphClass(active)} aria-hidden="true" />
                                        </button>
                                    ) : (
                                        col.header
                                    )}
                                </TableHead>
                            );
                        })}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {sorted.map((row) => (
                        <TableRow key={rowKey(row)} className={rowClassName?.(row)}>
                            {columns.map((col) => (
                                <TableCell
                                    key={col.key}
                                    className={cn("py-2", col.numeric && "text-end tabular-nums", col.className)}
                                >
                                    {col.cell(row)}
                                </TableCell>
                            ))}
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    );
}
