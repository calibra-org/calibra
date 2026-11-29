import { cn } from "#/lib/utils";

/**
 * The shape half of a severity cue: a triangle for warning, an octagon for critical. Status is
 * never colour alone in the console — the same shape marks a breach on the plot, its legend entry
 * and the tooltip line, so the levels stay apart in greyscale, print and for colour-blind readers.
 *
 * `svg` renders a plot marker centred on (`x`, `y`) inside a chart (≥ 8px, with a 2px surface ring
 * so it separates from the line); otherwise a decorative inline icon sized by `className`.
 */
const TRIANGLE = "M0,-5.5 L5,3.5 L-5,3.5 Z";
const OCTAGON = "M-2.1,-5 L2.1,-5 L5,-2.1 L5,2.1 L2.1,5 L-2.1,5 L-5,2.1 L-5,-2.1 Z";

export function SeverityMarker({
    level,
    svg = false,
    x = 0,
    y = 0,
    className,
}: {
    level: "warning" | "critical";
    svg?: boolean;
    x?: number;
    y?: number;
    className?: string;
}) {
    const d = level === "critical" ? OCTAGON : TRIANGLE;
    const fill = level === "critical" ? "hsl(var(--danger-h))" : "hsl(var(--warning-h))";
    if (svg) {
        return (
            <path
                d={d}
                transform={`translate(${x},${y})`}
                fill={fill}
                stroke="hsl(var(--card))"
                strokeWidth={2}
                paintOrder="stroke"
                aria-hidden="true"
            />
        );
    }
    return (
        <svg viewBox="-6 -6 12 12" className={cn("size-3 shrink-0", className)} aria-hidden="true">
            <path d={d} fill={fill} />
        </svg>
    );
}
