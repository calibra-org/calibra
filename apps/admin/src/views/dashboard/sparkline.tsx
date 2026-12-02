import { cn } from "#/lib/utils";

import { sparklinePoints } from "./dashboard-lib";

const WIDTH = 72;
const HEIGHT = 24;

/**
 * A KPI tile's trend line (72×24, prototype `.spark`): one 1.5px stroke, no axes, no fill.
 * Time runs left to right in both directions, like the sales trend. Decorative: the tile's value and delta carry the meaning, so it is hidden from assistive tech.
 * `muted` draws it in the comparison grey (a queue, not a trend to celebrate).
 */
export function Sparkline({ values, muted = false, className }: { values: number[]; muted?: boolean; className?: string }) {
    const points = sparklinePoints(values, WIDTH, HEIGHT);
    return (
        <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            width={WIDTH}
            height={HEIGHT}
            aria-hidden="true"
            className={cn("shrink-0 overflow-visible", className)}
        >
            {points.length > 1 ? (
                <polyline
                    points={points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}
                    fill="none"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={muted ? "stroke-chart-comparison" : "stroke-chart-1"}
                />
            ) : null}
        </svg>
    );
}
