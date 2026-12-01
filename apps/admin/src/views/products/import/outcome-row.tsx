import type { ReactNode } from "react";

import { Badge } from "#/components/ui/badge";
import { cn } from "#/lib/utils";
import { SlugChip } from "#/views/products/_taxonomy-shared/slug-chip";

export type OutcomeTone = "danger" | "warning" | "info" | "success" | "muted";

const TONE_CLASS: Record<OutcomeTone, string> = {
    danger: "text-destructive",
    warning: "text-warning",
    info: "text-info",
    success: "text-success",
    muted: "text-muted-foreground",
};

/** Inline padding every flush row, hint and footnote in an outcome list shares with its card's header. */
export const OUTCOME_INSET = "px-4 sm:px-5";

export interface OutcomeRowProps {
    /** Severity icon from `#/icons`; sized and coloured here so every list draws it the same way. */
    icon?: ReactNode;
    tone?: OutcomeTone;
    title: ReactNode;
    /** Small muted label on the title line — the file row(s) this finding points at. */
    rowLabel?: ReactNode;
    description?: ReactNode;
    /** Chips line — compose with {@link OutcomeMeta}. */
    meta?: ReactNode;
    /** Anything the row needs below the meta line (a diff list, an inline retry field). */
    children?: ReactNode;
}

/**
 * One row of the importer's outcome lists (review tabs and the done step's error list). A fixed
 * anatomy — icon, title + row label on one line, muted description, chips — on one padding scale,
 * so every list in the wizard reads with the same rhythm. Rows sit flush in a `divide-y` list.
 */
export function OutcomeRow({
    icon,
    tone = "muted",
    title,
    rowLabel,
    description,
    meta,
    children,
}: OutcomeRowProps): React.JSX.Element {
    return (
        <li className={cn("flex gap-3 py-3", OUTCOME_INSET)}>
            {icon !== undefined ? (
                <span aria-hidden className={cn("flex h-5 shrink-0 items-center [&_svg]:size-4", TONE_CLASS[tone])}>
                    {icon}
                </span>
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                    <p className="min-w-0 font-medium text-ui leading-5">{title}</p>
                    {rowLabel !== undefined ? (
                        <span className="shrink-0 text-muted-foreground text-meta tabular-nums leading-5">{rowLabel}</span>
                    ) : null}
                </div>
                {description !== undefined ? <p className="text-muted-foreground text-ui leading-5">{description}</p> : null}
                {meta}
                {children}
            </div>
        </li>
    );
}

export interface OutcomeMetaProps {
    sku?: string | null;
    /** A product field label or the file's column name. */
    field?: string | null;
    /** Prefix read before the field chip, e.g. "Column". */
    fieldPrefix?: string;
    value?: string | null;
    /** Prefix read before the quoted value, e.g. "Value". */
    valuePrefix?: string;
}

/** The chips line under an outcome row: SKU as an LTR code chip, field as a label chip, value quoted. */
export function OutcomeMeta({ sku, field, fieldPrefix, value, valuePrefix }: OutcomeMetaProps): React.JSX.Element | null {
    const hasSku = sku !== undefined && sku !== null && sku !== "";
    const hasField = field !== undefined && field !== null && field !== "";
    const hasValue = value !== undefined && value !== null;
    if (!hasSku && !hasField && !hasValue) return null;
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-muted-foreground text-meta">
            {hasSku ? <SlugChip value={sku} className="max-w-56" /> : null}
            {hasField ? (
                <span className="inline-flex items-center gap-1">
                    {fieldPrefix !== undefined ? <span>{fieldPrefix}</span> : null}
                    <Badge variant="outline" className="py-px font-normal text-foreground">
                        <bdi>{field}</bdi>
                    </Badge>
                </span>
            ) : null}
            {hasValue ? (
                <span className="min-w-0 truncate">
                    {valuePrefix !== undefined ? `${valuePrefix} ` : null}«
                    <bdi className="text-foreground">{value === "" ? "—" : value}</bdi>»
                </span>
            ) : null}
        </div>
    );
}

/** A muted one-liner above or below a flush outcome list. */
export function OutcomeNote({
    children,
    position = "top",
}: {
    children: ReactNode;
    position?: "top" | "bottom";
}): React.JSX.Element {
    return (
        <p
            className={cn(
                "py-3 text-muted-foreground text-meta leading-5",
                OUTCOME_INSET,
                position === "top" ? "border-b" : "border-t",
            )}
        >
            {children}
        </p>
    );
}
