"use client";

import { useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "#/lib/utils";

import type { DonutSlice } from "./dashboard-lib";

const SIZE = 148;
const RADIUS = 60;
const STROKE = 14;
/** The gap between slices, in px along the ring. */
const GAP = 3;

/**
 * The status ring (prototype `.donut`): a muted track and one 14px arc per slice, clockwise from
 * twelve o'clock, with the total and its caption in the middle. The legend beside it names every
 * slice for screen readers, so the ring is `aria-hidden`; pointing at a slice (or its legend row,
 * through `active`) lifts it, fades the others and shows a tooltip naming it with its count and share.
 */
export function StatusDonut({
    slices,
    total,
    caption,
    describe,
    active,
    onActiveChange,
}: {
    slices: DonutSlice[];
    total: string;
    caption: string;
    /** The tooltip for a slice: its name and «۱۳ سفارش · ۵۴٪». */
    describe: (slice: DonutSlice) => { label: string; detail: string };
    /** The slice pointed at here or in the legend (`null` when none). */
    active: DonutSlice["key"] | null;
    onActiveChange: (key: DonutSlice["key"] | null) => void;
}) {
    const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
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

    const activeSlice = active === null ? undefined : slices.find((slice) => slice.key === active);
    const tip = activeSlice === undefined ? null : describe(activeSlice);

    return (
        <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }} onPointerLeave={() => setPointer(null)}>
            <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} aria-hidden="true" className="block">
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
                        pointerEvents="stroke"
                        className={cn(
                            "cursor-default transition-[opacity,stroke-width] duration-(--duration-fast) ease-out motion-reduce:transition-none",
                            active !== null && active !== arc.key && "opacity-35",
                        )}
                        style={active === arc.key ? { strokeWidth: STROKE + 4 } : undefined}
                        onPointerEnter={() => onActiveChange(arc.key)}
                        onPointerMove={(event) => {
                            const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
                            if (box !== undefined) setPointer({ x: event.clientX - box.left, y: event.clientY - box.top });
                        }}
                        onPointerLeave={() => onActiveChange(null)}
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
            {/** Portalled and `fixed` in viewport coordinates, so the card's overflow never clips it. */}
            {tip !== null && pointer !== null
                ? createPortal(
                      <div
                          role="tooltip"
                          className="pointer-events-none fixed z-50 flex w-max max-w-48 -translate-x-1/2 -translate-y-[calc(100%+12px)] flex-col gap-0.5 rounded-md border border-border bg-popover px-2.5 py-1.5 text-popover-foreground shadow-md"
                          style={{
                              left: Math.min(Math.max(pointer.x, 104), window.innerWidth - 104),
                              top: Math.max(pointer.y, 64),
                          }}
                      >
                          <span className="flex items-center gap-1.5 font-medium text-ui">
                              <span
                                  aria-hidden="true"
                                  className="size-2 shrink-0 rounded-full"
                                  style={{ background: activeSlice?.color }}
                              />
                              {tip.label}
                          </span>
                          <span className="text-meta text-muted-foreground tabular-nums">{tip.detail}</span>
                      </div>,
                      document.body,
                  )
                : null}
        </div>
    );
}
