"use client";

import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

import { SECONDARY_LINE_CLASS } from "./shared";
import type { TypeIndicator, TypeIndicatorTone } from "./type-indicators";

const CIRCLE_TONE: Record<TypeIndicatorTone, string> = {
    neutral: "bg-muted text-muted-foreground",
    info: "bg-info-subtle text-info",
    success: "bg-success-subtle text-success",
};

export interface TypeCircleProps {
    indicator: TypeIndicator;
    /** `sm` 20px with a 12px glyph (beside a label); `md` 24px with a 14px glyph (heading a two-line cell). */
    size?: "sm" | "md";
    /**
     * Drop the tint for this row only (restraint rule 1: the type tint is the lowest-ranked accent).
     * The glyph still carries the meaning.
     */
    muted?: boolean;
    /** When there is no visible label, the type's name for `aria-label` and `title`. */
    label?: string;
}

/** The circle alone: no border, ring or dot. */
export function TypeCircle({ indicator, size = "sm", muted = false, label }: TypeCircleProps) {
    const Icon = indicator.icon;
    const tone: TypeIndicatorTone = muted ? "neutral" : indicator.tone;
    return (
        <span
            data-tone={tone}
            role={label ? "img" : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : true}
            title={label}
            className={cn(
                "inline-grid shrink-0 place-items-center rounded-full",
                size === "md" ? "size-6" : "size-5",
                CIRCLE_TONE[tone],
            )}
        >
            <Icon className={size === "md" ? "size-3.5" : "size-3"} aria-hidden="true" />
        </span>
    );
}

export interface DataGridCellTypeProps {
    indicator: TypeIndicator;
    /** The type's name («درصدی»). Beside the circle, or the muted second line under `value`. */
    label: string;
    /**
     * When set, the circle (24px) heads a two-line stack: `value` on top (the row's anchor figure,
     * «۱۵٪») and the type label muted under it. This replaces a separate type column. When `value`
     * is the label itself (free shipping has no amount), it shows once.
     */
    value?: ReactNode;
    /** Hide the label and keep it as the circle's `aria-label` / `title` (a dense column). */
    iconOnly?: boolean;
    /** See {@link TypeCircleProps.muted}. */
    muted?: boolean;
}

/** Kind 4, the type indicator: the rationed tinted circle that names a category. */
export function DataGridCellType({ indicator, label, value, iconOnly = false, muted = false }: DataGridCellTypeProps) {
    if (iconOnly) return <TypeCircle indicator={indicator} muted={muted} label={label} />;
    if (value !== undefined) {
        return (
            <span className="flex min-w-0 items-center gap-2" title={label}>
                <TypeCircle indicator={indicator} size="md" muted={muted} />
                <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium text-foreground text-ui tabular-nums">{value}</span>
                    {value === label ? null : <span className={SECONDARY_LINE_CLASS}>{label}</span>}
                </span>
            </span>
        );
    }
    return (
        <span className="flex min-w-0 items-center gap-1.5">
            <TypeCircle indicator={indicator} muted={muted} />
            <span className="truncate text-foreground text-ui" title={label}>
                {label}
            </span>
        </span>
    );
}
DataGridCellType.displayName = "DataGridCellType";
