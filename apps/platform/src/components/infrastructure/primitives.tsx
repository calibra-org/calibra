"use client";

import { useLocale, useTranslations } from "next-intl";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { InlineEmpty } from "#/components/Panel";
import { type PillTone, StatusPill } from "#/components/StatusPill";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { ChevronDown, ChevronsUpDown, ChevronUp, CircleSlash } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { InfraLevel, InfraRange } from "#/lib/types";
import { cn } from "#/lib/utils";

/** Shared live-view state: auto-refresh pause + the chart range, set once in the view header. */
export interface InfraLive {
    paused: boolean;
    range: InfraRange;
}

const InfraLiveContext = createContext<InfraLive>({ paused: false, range: "1h" });

export function InfraLiveProvider({ value, children }: { value: InfraLive; children: ReactNode }) {
    return <InfraLiveContext.Provider value={value}>{children}</InfraLiveContext.Provider>;
}

export function useInfraLive(): InfraLive {
    return useContext(InfraLiveContext);
}

/** A section that is `available: false` — the reason in plain words, never a red error. */
export function Unavailable({ reason, className }: { reason: string | null | undefined; className?: string }) {
    const t = useTranslations("Infra");
    const key = reason ?? "error";
    return (
        <InlineEmpty icon={CircleSlash} className={className}>
            <span className="font-medium text-foreground">{t("unavailable")}</span>
            <span className="ms-1.5">{t.has(`reason.${key}`) ? t(`reason.${key}`) : t("reason.error")}</span>
        </InlineEmpty>
    );
}

export const LEVEL_TONE: Record<InfraLevel, PillTone> = {
    ok: "success",
    warning: "warning",
    critical: "danger",
    unknown: "neutral",
};

/** Status pill for an infrastructure level, with the level spelled out (never colour alone). */
export function LevelPill({ level, children }: { level: InfraLevel; children?: ReactNode }) {
    const t = useTranslations("Infra");
    return <StatusPill tone={LEVEL_TONE[level]}>{children ?? t(`level.${level}`)}</StatusPill>;
}

/** "updated 12s ago", re-rendered every second from the query's `dataUpdatedAt`. */
export function UpdatedAgo({ at, paused }: { at: number; paused: boolean }) {
    const t = useTranslations("Infra");
    const locale = useLocale();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(id);
    }, []);
    if (!at) return null;
    const seconds = Math.max(0, Math.round((now - at) / 1000));
    return (
        <span className="text-muted-foreground text-xs tabular-nums" aria-live="off">
            {paused
                ? t("pausedAgo", { seconds: formatNumber(seconds, locale) })
                : t("updatedAgo", { seconds: formatNumber(seconds, locale) })}
        </span>
    );
}

export interface Column<T> {
    key: string;
    header: string;
    cell: (row: T) => ReactNode;
    /** Present = sortable by this value. */
    sortValue?: (row: T) => number | string | null;
    className?: string;
    /** Numeric columns align to the end. */
    numeric?: boolean;
}

/**
 * Small client-side sortable table (lists here are bounded server-side: ≤ 50 rows). Clicking a
 * header toggles asc/desc; the active caret shows the direction. Scrolls horizontally on phones.
 */
export function SortableTable<T>({
    columns,
    rows,
    rowKey,
    initialSort,
    empty,
    label,
}: {
    columns: Column<T>[];
    rows: T[];
    rowKey: (row: T) => string;
    initialSort?: { key: string; dir: "asc" | "desc" };
    empty?: ReactNode;
    label: string;
}) {
    const [sort, setSort] = useState(initialSort ?? null);
    const sorted = useMemo(() => {
        const col = sort ? columns.find((c) => c.key === sort.key) : undefined;
        if (!sort || !col?.sortValue) return rows;
        const get = col.sortValue;
        return [...rows].sort((a, b) => {
            const va = get(a);
            const vb = get(b);
            if (va === vb) return 0;
            if (va === null) return 1;
            if (vb === null) return -1;
            const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
            return sort.dir === "asc" ? cmp : -cmp;
        });
    }, [rows, sort, columns]);

    if (rows.length === 0 && empty) return <div className="p-4">{empty}</div>;

    return (
        <div className="overflow-x-auto">
            <Table aria-label={label}>
                <TableHeader>
                    <TableRow>
                        {columns.map((col) => {
                            const active = sort?.key === col.key;
                            const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ChevronUp : ChevronDown;
                            return (
                                <TableHead
                                    key={col.key}
                                    className={cn("whitespace-nowrap", col.numeric && "text-end", col.className)}
                                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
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
                                            className="inline-flex items-center gap-1 align-middle outline-none hover:text-foreground focus-visible:text-foreground"
                                        >
                                            {col.header}
                                            <Icon
                                                className={cn(
                                                    "size-3.5",
                                                    active ? "text-foreground" : "text-muted-foreground/40",
                                                )}
                                                aria-hidden="true"
                                            />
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
                        <TableRow key={rowKey(row)}>
                            {columns.map((col) => (
                                <TableCell
                                    key={col.key}
                                    className={cn("whitespace-nowrap", col.numeric && "text-end tabular-nums", col.className)}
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

/** Label / value rows for small fact panels (build info, bucket, backup). */
export function Facts({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
    return (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {items.map((item) => (
                <div key={item.label} className="contents">
                    <dt className="text-muted-foreground">{item.label}</dt>
                    <dd className="min-w-0 truncate text-end font-medium">{item.value}</dd>
                </div>
            ))}
        </dl>
    );
}

/**
 * Thin usage bar (0–1) coloured by level. Decorative: every call site prints the same figure as
 * text beside it, so the bar is hidden from assistive tech instead of duplicating the number.
 */
export function UsageBar({ ratio, level }: { ratio: number; level: InfraLevel }) {
    const fill = { ok: "bg-success", warning: "bg-warning", critical: "bg-danger", unknown: "bg-muted-foreground" }[level];
    return (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className={cn("h-full rounded-full", fill)} style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }} />
        </div>
    );
}
