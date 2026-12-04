import type { ComponentType, ReactNode, SVGProps } from "react";

import { TrendingUp } from "#/icons";

import { CARD } from "./admin-ui";

interface KpiTileProps {
    label: string;
    icon: ComponentType<SVGProps<SVGSVGElement>>;
    /** The figure (a {@link RollingNumber} when the story moves it). */
    value: ReactNode;
    /** The trailing unit set smaller after the figure («میلیون تومان»). */
    unit?: string;
    /** The signed delta, already formatted (a swap when it moves); always an increase in the demo. */
    delta?: ReactNode;
    /** The delta's comparison («نسبت به دیروز»). */
    comparison?: string;
    /** In the delta's place when there is no comparison: the queue's overdue pill. */
    context?: ReactNode;
    chart: ReactNode;
}

/**
 * A KPI tile, copied from `apps/admin/src/components/StatCard.tsx`: a `text-meta` label with the
 * muted 16px icon in a 28px `bg-inset` chip at the inline end, the value in `text-kpi` tabular
 * figures (a trailing currency phrase drops to `text-meta`), then the delta beside its comparison
 * and the 72×24 sparkline at the inline end of the third line. No shadow, no toned icon chip.
 */
export function KpiTile({ label, icon: Icon, value, unit, delta, comparison, context, chart }: KpiTileProps) {
    return (
        <div className={`${CARD} h-full`}>
            <div className="flex flex-col gap-1 p-4">
                <div className="flex min-w-0 items-start justify-between gap-2">
                    <span className="truncate pt-0.5 font-medium text-meta text-muted-foreground">{label}</span>
                    <span className="-mb-2 grid size-7 shrink-0 place-items-center rounded-md bg-inset">
                        <Icon className="size-4 text-faint" />
                    </span>
                </div>
                <span className="font-semibold text-foreground-heading text-kpi tabular-nums">
                    {value}
                    {unit !== undefined && (
                        <>
                            {" "}
                            <span className="whitespace-nowrap font-medium text-meta text-muted-foreground">{unit}</span>
                        </>
                    )}
                </span>
                <div className="mt-1.5 flex min-h-6 min-w-0 items-center gap-1.5 text-meta">
                    {delta === undefined ? (
                        context
                    ) : (
                        <>
                            <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-positive">
                                <TrendingUp className="size-3" />
                                <span className="tabular-nums">{delta}</span>
                            </span>
                            <span className="truncate text-faint">{comparison}</span>
                        </>
                    )}
                    <span className="ms-auto flex shrink-0">{chart}</span>
                </div>
            </div>
        </div>
    );
}
