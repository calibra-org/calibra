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
    draft: "hsl(var(--chart-3))",
    pending: "hsl(var(--chart-4))",
    on_hold: "hsl(var(--chart-5))",
    processing: "hsl(var(--chart-1))",
    completed: "hsl(var(--chart-2))",
    cancelled: "hsl(var(--muted-foreground))",
    refunded: "hsl(var(--destructive))",
    failed: "hsl(var(--destructive))",
};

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
    const rows = useMemo(() => data.filter((row) => row.count > 0), [data]);
    const slices = useMemo(() => data.map((row) => ({ ...row, name: t(row.status), value: row.count })), [data, t]);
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
                        {data.map((row) => (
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
