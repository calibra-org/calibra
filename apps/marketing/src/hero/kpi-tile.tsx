import type { ReactNode } from "react";

import { CARD } from "./admin-ui";
import { HeroIcon, type HeroIconName } from "./hero-icon";

interface KpiTileProps {
    label: string;
    icon: HeroIconName;
    /** The figure (a {@link RollingNumber} when the story moves it). */
    value: ReactNode;
    /** The trailing unit set smaller after the figure («میلیون تومان»). */
    unit?: string;
    /** The signed delta, already formatted (a swap when it moves); always an increase in the demo. */
    delta?: ReactNode;
    /**
     * The delta's comparison («نسبت به دیروز»). The hero leaves it out: its tiles are about 220px
     * wide (the mock's main column is narrower than the admin's at a real 1440 viewport), so the
     * phrase would only ever show as a truncated stub beside the delta and the sparkline.
     */
    comparison?: string;
    /**
     * In the delta's place when there is no delta: the queue's overdue pill. It may shrink and
     * truncate, so the foot never runs past the tile's padding.
     */
    context?: ReactNode;
    /**
     * The sparkline; it places itself at the foot's inline end (`ms-auto`). The queue tile leaves it
     * out: at the mock's ~186px of content width the overdue pill and a 72px line do not both fit.
     */
    chart?: ReactNode;
    /**
     * Whether the third line (delta or context, and the sparkline) is drawn. The final CTA's empty
     * dashboard has nothing to compare yet, so its tiles are the label and the «۰» only.
     */
    foot?: boolean;
}

/**
 * A KPI tile, copied from `apps/admin/src/components/StatCard.tsx`: a `text-meta` label with the
 * muted 16px icon in a 28px `bg-inset` chip at the inline end, the value in `text-kpi` tabular
 * figures (a trailing currency phrase drops to `text-meta`), then the delta (beside its comparison,
 * when given) or the context pill, and the 72×24 sparkline at the inline end of the third line. No shadow, no toned icon chip.
 *
 * In the phone frame's two-by-two grid (PLAN §3.2) a tile is the label and the figure only, at 12px
 * padding: at about 130px of content width the overdue pill (142px) cannot fit, a delta beside a
 * 72px line cannot either, and the 520px frame needs the height for the order rows S2 lands in.
 * On the narrowest phones (under 340px) the icon chip goes too, so the label keeps its whole width.
 */
export function KpiTile({ label, icon, value, unit, delta, comparison, context, chart, foot = true }: KpiTileProps) {
    return (
        <div className={`${CARD} h-full gap-1 p-4 max-md:p-3`}>
            <div className="flex min-w-0 items-start justify-between gap-2">
                <span className="truncate pt-0.5 font-medium text-meta text-muted-foreground">{label}</span>
                <span className="-mb-2 grid size-7 shrink-0 place-items-center rounded-md bg-inset max-[340px]:hidden">
                    <HeroIcon name={icon} className="size-4 text-faint" />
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
            {foot ? (
                <div className="mt-1.5 flex min-h-6 min-w-0 items-center gap-1.5 text-meta max-md:hidden">
                    {delta === undefined ? (
                        <span className="flex min-w-0 overflow-hidden">{context}</span>
                    ) : (
                        <>
                            <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-positive tabular-nums">
                                <HeroIcon name="trendingUp" className="size-3" />
                                {delta}
                            </span>
                            {comparison !== undefined && <span className="truncate text-faint">{comparison}</span>}
                        </>
                    )}
                    {chart}
                </div>
            ) : null}
        </div>
    );
}
