"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { formatNumber } from "#/lib/format";
import type { OrderStatus } from "#/lib/types";

import { useMountOnlyAnimation } from "./use-mount-only-animation";

interface OrdersByStatusChartProps {
    data: { status: OrderStatus; count: number }[];
    height?: number;
}

/** Slice colour per status — exported so the legend beside the chart uses the same mapping. */
export const ORDER_STATUS_CHART_COLORS: Record<OrderStatus, string> = {
    completed: "var(--chart-status-completed)",
    processing: "var(--chart-status-processing)",
    pending: "var(--chart-status-pending)",
    refunded: "var(--chart-status-refunded)",
    on_hold: "var(--chart-status-on-hold)",
    failed: "var(--chart-status-failed)",
    cancelled: "var(--chart-status-cancelled)",
    draft: "var(--chart-status-draft)",
};

/**
 * Fixed slice + legend order. Neighbouring slices were validated as pairs (CVD + normal-vision
 * separation, light and dark), so the order is part of the palette — never sort by count.
 */
const STATUS_ORDER: readonly OrderStatus[] = [
    "completed",
    "processing",
    "pending",
    "refunded",
    "on_hold",
    "failed",
    "cancelled",
    "draft",
];

/** Static tooltip box hoisted so recharts sees a stable identity across renders. */
const TOOLTIP_CONTENT_STYLE = {
    background: "hsl(var(--popover))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 8,
    color: "hsl(var(--popover-foreground))",
    fontSize: 12,
};

/** At most this many slices (spec §6.5); the smallest statuses past it fold into one "Other" slice. */
const MAX_SLICES = 5;

/** The folded slice's key and colour: a quiet neutral, so it never reads as a status of its own. */
const OTHER_KEY = "other";
const OTHER_COLOR = "hsl(var(--chart-2))";

interface Slice {
    key: string;
    name: string;
    value: number;
    color: string;
}

/**
 * Donut of order counts per status with a one-column legend (dot, label, count) beside it, so the
 * slice colours can be read without hovering. Calm by design (spec §6.5): a thin ring, at most five
 * slices — the four largest statuses keep their validated colours, the rest fold into "Other".
 */
export function OrdersByStatusChart({ data, height = 200 }: OrdersByStatusChartProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("OrderStatus");
    const tDashboard = useTranslations("Dashboard");
    const animation = useMountOnlyAnimation();
    const rows = useMemo(
        () =>
            data
                .filter((row) => row.count > 0)
                .toSorted((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)),
        [data],
    );
    const slices = useMemo((): Slice[] => {
        const toSlice = (row: { status: OrderStatus; count: number }): Slice => ({
            key: row.status,
            name: t(row.status),
            value: row.count,
            color: ORDER_STATUS_CHART_COLORS[row.status],
        });
        if (rows.length <= MAX_SLICES) return rows.map(toSlice);
        /** Keep the largest statuses (still in the validated palette order), fold the rest. */
        const kept = new Set(
            rows
                .toSorted((a, b) => b.count - a.count)
                .slice(0, MAX_SLICES - 1)
                .map((row) => row.status),
        );
        const other = rows.filter((row) => !kept.has(row.status)).reduce((sum, row) => sum + row.count, 0);
        return [
            ...rows.filter((row) => kept.has(row.status)).map(toSlice),
            { key: OTHER_KEY, name: tDashboard("ordersByStatusOther"), value: other, color: OTHER_COLOR },
        ];
    }, [rows, t, tDashboard]);
    const formatTooltipValue = useCallback(
        (value: unknown, name: unknown): [string, string] => [formatNumber(Number(value), locale), String(name)],
        [locale],
    );
    return (
        <div className="flex flex-col gap-4">
            <ResponsiveContainer width="100%" height={height}>
                <PieChart>
                    <Pie
                        data={slices}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius="64%"
                        outerRadius="80%"
                        paddingAngle={2}
                        stroke="hsl(var(--card))"
                        strokeWidth={2}
                        {...animation}
                    >
                        {slices.map((slice) => (
                            <Cell key={slice.key} fill={slice.color} />
                        ))}
                    </Pie>
                    <Tooltip contentStyle={TOOLTIP_CONTENT_STYLE} formatter={formatTooltipValue} />
                </PieChart>
            </ResponsiveContainer>
            <ul className="flex flex-col gap-1.5 text-meta">
                {slices.map((slice) => (
                    <li key={slice.key} className="flex items-center gap-2">
                        <span
                            aria-hidden="true"
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: slice.color }}
                        />
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">{slice.name}</span>
                        <span className="font-medium text-foreground tabular-nums">{formatNumber(slice.value, locale)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
