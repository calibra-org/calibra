import { formatPercent } from "@raayti/shared/format";

import { adminString } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";
import { type OrderStatus, statuses, statusTotal } from "#/mocks/demo-shop";

import { AdminCard } from "./admin-ui";
import { RANGE_DAYS } from "./top-products";

const SIZE = 148;
const RADIUS = 60;
const STROKE = 14;
/** The gap between slices, in px along the ring. */
const GAP = 3;

/** The donut colour per status (`STATUS_COLOR`, `dashboard-lib.ts`): the status pill's tone. */
const COLOR: Record<OrderStatus, string> = {
    completed: "hsl(var(--chart-status-completed))",
    processing: "hsl(var(--chart-status-processing))",
    pending: "hsl(var(--chart-status-pending))",
    cancelled: "hsl(var(--chart-status-cancelled))",
};

/**
 * «سفارش‌ها بر اساس وضعیت» (`apps/admin/src/views/dashboard/status-card.tsx` + `status-donut.tsx`):
 * a muted track and one 14px arc per status, clockwise from twelve o'clock with a 3px gap, the total
 * and «سفارش» in the middle, and the legend of count and share beside it. The card's three
 * fulfilment lines under the ring are left out: they sit below the frame's dissolve.
 */
export function StatusDonut() {
    const circumference = 2 * Math.PI * RADIUS;
    const centre = SIZE / 2;
    const lengths = statuses.map((slice) => (slice.count / statusTotal) * circumference);
    const arcs = statuses.map((slice, index) => {
        const length = lengths[index] ?? 0;
        /** Where this arc starts along the ring: the sum of the arcs before it. */
        const offset = lengths.slice(0, index).reduce((sum, value) => sum + value, 0);
        return { key: slice.key, dash: `${Math.max(0, length - GAP).toFixed(2)} ${circumference.toFixed(2)}`, offset };
    });

    return (
        <AdminCard
            title={adminString("Dashboard.statuses.title")}
            subtitle={adminString("Dashboard.statuses.subtitle", { days: num(RANGE_DAYS) })}
        >
            <div className="px-5 pt-5 pb-2">
                <div className="grid grid-cols-[148px_minmax(0,1fr)] items-center gap-6">
                    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} className="block">
                        <circle cx={centre} cy={centre} r={RADIUS} fill="none" strokeWidth={STROKE} className="stroke-muted" />
                        {arcs.map((arc) => (
                            <circle
                                key={arc.key}
                                cx={centre}
                                cy={centre}
                                r={RADIUS}
                                fill="none"
                                strokeWidth={STROKE}
                                stroke={COLOR[arc.key]}
                                strokeDasharray={arc.dash}
                                strokeDashoffset={(-arc.offset).toFixed(2)}
                                transform={`rotate(-90 ${centre} ${centre})`}
                            />
                        ))}
                        <text
                            x={centre}
                            y={centre + 2}
                            textAnchor="middle"
                            className="fill-foreground-heading font-bold text-kpi tabular-nums"
                        >
                            {num(statusTotal)}
                        </text>
                        <text x={centre} y={centre + 22} textAnchor="middle" className="fill-faint text-meta">
                            {adminString("Dashboard.statuses.caption")}
                        </text>
                    </svg>
                    <ul className="flex flex-col gap-2 text-ui">
                        {statuses.map((slice) => (
                            <li
                                key={slice.key}
                                className="-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 text-muted-foreground"
                            >
                                <span className="size-2 shrink-0 rounded-full" style={{ background: COLOR[slice.key] }} />
                                <span className="truncate">{adminString(`OrderStatus.${slice.key}`)}</span>
                                <b className="ms-auto font-semibold text-foreground tabular-nums">{num(slice.count)}</b>
                                <span className="min-w-9 text-end text-faint text-meta tabular-nums">
                                    {formatPercent((slice.count / statusTotal) * 100, "fa", 0)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </AdminCard>
    );
}
