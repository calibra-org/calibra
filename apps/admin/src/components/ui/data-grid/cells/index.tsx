"use client";

import type { Locale } from "@raayti/shared/i18n";
import type { ReactNode } from "react";

import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { formatDateTime, formatNumber, formatPercent } from "#/lib/format";
import { cn } from "#/lib/utils";

import { isBlank, MutedEmpty } from "./shared";

/**
 * The data-grid cell vocabulary (CELLS.md "Cell vocabulary", design-system §6.3.1): a small, fixed
 * set of cell kinds every admin table column renders exactly one of. Each cell normalises `null` /
 * `undefined` / `""` to a muted em-dash, and uses Calm Neutral semantic tokens only.
 *
 *   cell: ({ row }) => <DataGridCellId value={row.original.number} locale={locale} href={…} />,
 *   cell: ({ row }) => <DataGridCellMoney value={row.original.totalMinor} locale={locale} anchor />,
 *   cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={locale} withTime />,
 *   cell: ({ row }) => <DataGridCellStatus tone="success">{t("status.published")}</DataGridCellStatus>,
 */

export { copyText, DataGridCopyButton, ROW_REVEAL_CLASS, useCopyToClipboard, type DataGridCopyButtonProps } from "./copy-button";
export { DataGridCellDate, type DataGridCellDateProps } from "./date";
export {
    DataGridCellAvatar,
    DataGridCellEntity,
    DataGridCellImage,
    type CellThumbSize,
    type DataGridCellAvatarProps,
    type DataGridCellEntityProps,
    type DataGridCellImageProps,
} from "./entity";
export {
    DataGridCellCount,
    DataGridCellMeter,
    DataGridCellMoney,
    DataGridCellRating,
    type DataGridCellCountProps,
    type DataGridCellMeterProps,
    type DataGridCellMoneyProps,
    type DataGridCellRatingProps,
} from "./figures";
export {
    CodeChip,
    DataGridCellCode,
    DataGridCellId,
    type CellCopy,
    type CodeChipProps,
    type DataGridCellCodeProps,
    type DataGridCellIdProps,
} from "./identity";
export { fitChips, sameChipFit, type ChipFit, type ChipFitInput } from "./chip-fit";
/**
 * The list cell (kind 10: `DataGridCellList`, `DataGridCellTags`) is imported from `./list` directly,
 * not re-exported here: it carries the hover card, and a barrel re-export put it in every route that
 * uses any cell (media, stock), past their bundle budgets.
 */
export { BooleanMark, DataGridCellBoolean, type BooleanMarkProps } from "./marks";
export { CellStack, EMDASH, MutedEmpty as DataGridCellEmpty, SECONDARY_LINE_CLASS } from "./shared";
export {
    DEADLINE_WARNING_DAYS,
    deadlineTone,
    MAX_ROW_ACCENTS,
    meterTone,
    rationRowAccents,
    ROW_ACCENT_RANK,
    type DeadlineTone,
    type MeterTone,
    type RowAccent,
} from "./tones";
export { DataGridCellType, TypeCircle, type DataGridCellTypeProps, type TypeCircleProps } from "./type";
export {
    defineTypeIndicators,
    MAX_TONED_TYPES,
    type TypeIndicator,
    type TypeIndicatorMap,
    type TypeIndicatorTone,
} from "./type-indicators";

export interface DataGridCellTextProps {
    value: string | null | undefined;
    truncate?: boolean;
    className?: string;
}

/** Plain 400 text, truncated with a `title`. */
export function DataGridCellText({ value, truncate = true, className }: DataGridCellTextProps) {
    if (isBlank(value)) return <MutedEmpty />;
    return (
        <span className={cn(truncate && "block truncate", className)} title={truncate ? value : undefined}>
            {value}
        </span>
    );
}
DataGridCellText.displayName = "DataGridCellText";

export interface DataGridCellDateTimeProps {
    value: Date | string | null | undefined;
    locale: Locale;
    className?: string;
}

/** Absolute date and time on one line (logs). Prefer `DataGridCellDate withTime` in lists. */
export function DataGridCellDateTime({ value, locale, className }: DataGridCellDateTimeProps) {
    if (value === null || value === undefined || value === "") return <MutedEmpty />;
    const iso = value instanceof Date ? value.toISOString() : value;
    return (
        <time dateTime={iso} className={cn("tabular-nums", className)}>
            {formatDateTime(iso, locale)}
        </time>
    );
}
DataGridCellDateTime.displayName = "DataGridCellDateTime";

export interface DataGridCellNumberProps {
    value: number | null | undefined;
    locale: Locale;
    className?: string;
}

export function DataGridCellNumber({ value, locale, className }: DataGridCellNumberProps) {
    if (value === null || value === undefined) return <MutedEmpty />;
    return <span className={cn("tabular-nums", className)}>{formatNumber(value, locale)}</span>;
}
DataGridCellNumber.displayName = "DataGridCellNumber";

export interface DataGridCellPercentProps {
    value: number | null | undefined;
    locale: Locale;
    fractionDigits?: number;
    className?: string;
}

export function DataGridCellPercent({ value, locale, fractionDigits, className }: DataGridCellPercentProps) {
    if (value === null || value === undefined) return <MutedEmpty />;
    return <span className={cn("tabular-nums", className)}>{formatPercent(value, locale, fractionDigits)}</span>;
}
DataGridCellPercent.displayName = "DataGridCellPercent";

export interface DataGridCellStatusProps {
    tone: StatusTone;
    children: ReactNode;
    /** `false`: the dotless attention pill (payment, stock, review states); the table's status column keeps the dot. */
    dot?: boolean;
    title?: string;
}

/**
 * Kind 5, the status pill: the §6.7 tinted dot pill (`StatusBadge`), toned through the domain's
 * `status-tone.ts`. The only dot pill in a table; other states are dotless attention pills.
 */
export function DataGridCellStatus({ tone, children, dot = true, title }: DataGridCellStatusProps) {
    return (
        <StatusBadge tone={tone} dot={dot} title={title}>
            {children}
        </StatusBadge>
    );
}
DataGridCellStatus.displayName = "DataGridCellStatus";
