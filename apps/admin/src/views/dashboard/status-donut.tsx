import type { DonutSlice } from "./dashboard-lib";

const SIZE = 148;
const RADIUS = 60;
const STROKE = 14;
/** The gap between slices, in px along the ring. */
const GAP = 3;

/**
 * The status ring (prototype `.donut`): a muted track and one 14px arc per slice, clockwise from
 * twelve o'clock, with the total and its caption in the middle. The legend beside it names every
 * slice, so the ring itself is decorative.
 */
export function StatusDonut({ slices, total, caption }: { slices: DonutSlice[]; total: string; caption: string }) {
    const circumference = 2 * Math.PI * RADIUS;
    const centre = SIZE / 2;
    const lengths = slices.map((slice) => slice.share * circumference);
    const arcs = slices.map((slice, index) => {
        const length = lengths[index] ?? 0;
        const visible = slices.length > 1 ? Math.max(0, length - GAP) : length;
        /** Where this arc starts along the ring: the sum of the arcs before it. */
        const offset = lengths.slice(0, index).reduce((sum, value) => sum + value, 0);
        return { key: slice.key, color: slice.color, dash: `${visible.toFixed(2)} ${circumference.toFixed(2)}`, offset };
    });

    return (
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} aria-hidden="true" className="shrink-0">
            <circle cx={centre} cy={centre} r={RADIUS} fill="none" strokeWidth={STROKE} className="stroke-muted" />
            {arcs.map((arc) => (
                <circle
                    key={arc.key}
                    cx={centre}
                    cy={centre}
                    r={RADIUS}
                    fill="none"
                    strokeWidth={STROKE}
                    stroke={arc.color}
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
                {total}
            </text>
            <text x={centre} y={centre + 22} textAnchor="middle" className="fill-faint text-meta">
                {caption}
            </text>
        </svg>
    );
}
