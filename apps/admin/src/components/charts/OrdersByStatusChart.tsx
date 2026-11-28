"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { formatNumber } from "#/lib/format";
import type { OrderStatus } from "#/lib/types";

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

/**
 * Donut of order counts per status with a legend (swatch, label, count) under it, so the slice
 * colours can be read without hovering.
 */
export function OrdersByStatusChart({ data, height = 260 }: OrdersByStatusChartProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("OrderStatus");
    const rows = data.filter((row) => row.count > 0);
    return (
        <div className="flex flex-col gap-3">
            <ResponsiveContainer width="100%" height={height}>
                <PieChart>
                    <Pie
                        data={data.map((row) => ({ ...row, name: t(row.status), value: row.count }))}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius="55%"
                        outerRadius="80%"
                        paddingAngle={3}
                        stroke="hsl(var(--card))"
                        strokeWidth={2}
                    >
                        {data.map((row) => (
                            <Cell key={row.status} fill={ORDER_STATUS_CHART_COLORS[row.status]} />
                        ))}
                    </Pie>
                    <Tooltip
                        contentStyle={{
                            background: "hsl(var(--popover))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: 8,
                            color: "hsl(var(--popover-foreground))",
                            fontSize: 12,
                        }}
                        formatter={(value, name) => [formatNumber(Number(value), locale), name]}
                    />
                </PieChart>
            </ResponsiveContainer>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {rows.map((row) => (
                    <li key={row.status} className="flex items-center gap-2">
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
