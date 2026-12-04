import type { BeforeAfter } from "#/mocks/demo-shop";

import { domainOf, polylinePoints, sparklinePoints } from "./chart-geometry";

const WIDTH = 72;
const HEIGHT = 24;

/**
 * A KPI tile's trend line (`apps/admin/src/views/dashboard/sparkline.tsx`): 72×24, one 1.5px stroke,
 * no axes, time left to right in both directions. Both lines share one scale; when the series
 * changes (S3) the after line crossfades in over the before one, so only the last segment moves.
 * `muted` draws it in the comparison grey (a queue, not a trend to celebrate). It sits at the inline
 * end of the KPI tile's foot (`ms-auto`).
 */
export function Sparkline({ series, muted = false }: { series: BeforeAfter<readonly number[]>; muted?: boolean }) {
    const domain = domainOf(series.before, series.after);
    const stroke = muted ? "stroke-chart-comparison" : "stroke-chart-1";
    const before = polylinePoints(sparklinePoints(series.before, WIDTH, HEIGHT, domain));
    const after = polylinePoints(sparklinePoints(series.after, WIDTH, HEIGHT, domain));
    const line = { fill: "none", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
    return (
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} className="ms-auto shrink-0 overflow-visible">
            {before === after ? (
                <polyline points={before} {...line} className={stroke} />
            ) : (
                <g data-beat="s3">
                    <polyline points={before} {...line} className={stroke} data-v="before" />
                    <polyline points={after} {...line} className={stroke} data-v="after" />
                </g>
            )}
        </svg>
    );
}
