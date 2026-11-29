"use client";

import type { Locale } from "@calibra/shared/i18n";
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

/**
 * Donut of order counts per status with a legend (swatch, label, count) under it, so the slice
 * colours can be read without hovering.
 */
export function OrdersByStatusChart({ data, height = 260 }: OrdersByStatusChartProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("OrderStatus");
    const animation = useMountOnlyAnimation();
    const rows = useMemo(
        () =>
            data
                .filter((row) => row.count > 0)
                .toSorted((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)),
        [data],
    );
    const slices = useMemo(() => rows.map((row) => ({ ...row, name: t(row.status), value: row.count })), [rows, t]);
    const formatTooltipValue = useCallback(
        (value: unknown, name: unknown): [string, string] => [formatNumber(Number(value), locale), String(name)],
        [locale],
    );
    return (
        <div className="flex flex-col gap-3">
            <ResponsiveContainer width="100%" height={height}>
                <PieChart>
                    <Pie
                        data={slices}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius="55%"
                        outerRadius="80%"
                        paddingAngle={3}
                        stroke="hsl(var(--card))"
                        strokeWidth={2}
                        {...animation}
                    >
                        {rows.map((row) => (
                            <Cell key={row.status} fill={ORDER_STATUS_CHART_COLORS[row.status]} />
                        ))}
                    </Pie>
                    <Tooltip contentStyle={TOOLTIP_CONTENT_STYLE} formatter={formatTooltipValue} />
                </PieChart>
            </ResponsiveContainer>
            {/** The second column gets a divider so each count reads with its own status, not the neighbouring dot. */}
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {rows.map((row) => (
                    <li key={row.status} className="flex items-center gap-2 even:border-border even:border-s even:ps-4">
                        <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: ORDER_STATUS_CHART_COLORS[row.status] }}
                        />
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">{t(row.status)}</span>
                        <span className="font-medium tabular-nums">{formatNumber(row.count, locale)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
