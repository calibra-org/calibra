import { useId } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

/** One square of the mosaic. */
const CELL = 96;
const COLUMNS = 5;

/** The mosaic's shapes, drawn in one cell from its top-left corner. */
const SHAPES = {
    /** A quarter disc filling the cell, its centre in the named corner. */
    nw: "M0 0H96A96 96 0 0 1 0 96Z",
    ne: "M96 0V96A96 96 0 0 1 0 0Z",
    se: "M96 96H0A96 96 0 0 1 96 0Z",
    sw: "M0 96V0A96 96 0 0 1 96 96Z",
    /** Two arcs meeting in opposite corners. */
    leaf: "M0 0A96 96 0 0 1 96 96A96 96 0 0 1 0 0Z",
    leafBack: "M96 0A96 96 0 0 1 0 96A96 96 0 0 1 96 0Z",
    dot: "M48 20A28 28 0 1 1 48 76A28 28 0 1 1 48 20Z",
    /** A quarter ring. */
    arc: "M0 48A48 48 0 0 1 48 96H96A96 96 0 0 0 0 0Z",
    arcBack: "M96 48A48 48 0 0 0 48 96H0A96 96 0 0 1 96 0Z",
} as const;

type Cell = readonly [shape: keyof typeof SHAPES, strength: 1 | 2 | 3] | null;

/** One repeat of the mosaic, row by row. Empty cells and three strengths keep it from reading as a grid. */
const MOSAIC: readonly Cell[] = [
    ["se", 2],
    ["leaf", 1],
    null,
    ["arc", 2],
    ["nw", 1],
    ["ne", 1],
    ["dot", 3],
    ["sw", 2],
    null,
    ["leafBack", 2],
    null,
    ["arcBack", 1],
    ["nw", 3],
    ["se", 1],
    ["dot", 1],
    ["leaf", 2],
    null,
    ["ne", 1],
    ["leafBack", 3],
    ["sw", 1],
    ["arc", 1],
    ["se", 2],
    ["dot", 1],
    null,
    ["arcBack", 2],
];

const STRENGTH = { 1: 0.08, 2: 0.15, 3: 0.24 } as const;

/**
 * The sign-in page's decoration: an abstract mosaic of quarter discs, leaves and rings in the
 * current text colour, so it follows the shop's brand colour on any ground. Inline SVG with no
 * request of its own; it repeats, so it fills any size without scaling.
 */
export function LoginPattern({ className }: { className?: string }) {
    const id = useId();
    const size = CELL * COLUMNS;
    return (
        <svg aria-hidden="true" className={cn("pointer-events-none absolute inset-0 size-full", className)}>
            <defs>
                <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
                    {MOSAIC.map((cell, index) => {
                        if (!cell) return null;
                        const [shape, strength] = cell;
                        const x = (index % COLUMNS) * CELL;
                        const y = Math.floor(index / COLUMNS) * CELL;
                        return (
                            <path
                                key={`${x}-${y}`}
                                d={SHAPES[shape]}
                                transform={`translate(${x} ${y})`}
                                fill="currentColor"
                                fillOpacity={STRENGTH[strength]}
                            />
                        );
                    })}
                </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${id})`} />
        </svg>
    );
}
