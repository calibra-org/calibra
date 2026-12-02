"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { Check } from "#/icons";
import { formatNumber } from "#/lib/format";

import { EMDASH } from "./shared";

export interface BooleanMarkProps {
    value: boolean;
    /** Leave false blank (rule 7) when true is the rare case worth seeing (a collection on the home page). */
    onlyTrue?: boolean;
}

/**
 * Kind 9, the read-only boolean: a 16px check in `text-foreground` (yes is not green) for true, a
 * muted `—` for false, with sr-only yes / no. Never a disabled checkbox.
 */
export function BooleanMark({ value, onlyTrue = false }: BooleanMarkProps) {
    const commonT = useTranslations("Common");
    if (value) {
        return (
            <span className="inline-flex text-foreground">
                <Check className="size-4" aria-hidden="true" />
                <span className="sr-only">{commonT("yes")}</span>
            </span>
        );
    }
    if (onlyTrue) return <span className="sr-only">{commonT("no")}</span>;
    return (
        <span className="text-muted-foreground">
            <span aria-hidden="true">{EMDASH}</span>
            <span className="sr-only">{commonT("no")}</span>
        </span>
    );
}
BooleanMark.displayName = "BooleanMark";

/** The data-grid name for {@link BooleanMark}. */
export const DataGridCellBoolean = BooleanMark;

export interface DataGridCellTagsProps {
    items: readonly string[];
    locale: Locale;
    /** How many chips show before the «+N» count chip. Default 2. */
    max?: number;
}

/**
 * Kind 10, tags: at most two neutral §6.7 tag chips (`max-w-28`), then a «+N» count chip whose
 * `title` lists the rest. One line, no colour, no icons. Empty is blank (tags are optional).
 */
export function DataGridCellTags({ items, locale, max = 2 }: DataGridCellTagsProps) {
    const t = useTranslations("DataGrid.cells");
    if (items.length === 0) return null;
    const shown = items.slice(0, max);
    const rest = items.slice(max);
    return (
        <span className="flex min-w-0 items-center gap-1 overflow-hidden">
            {shown.map((item) => (
                <span
                    key={item}
                    title={item}
                    className="inline-block h-5 max-w-28 shrink-0 truncate rounded-md bg-muted px-2 text-meta text-muted-foreground leading-5"
                >
                    {item}
                </span>
            ))}
            {rest.length > 0 ? (
                <span
                    title={rest.join("، ")}
                    className="inline-flex h-5 shrink-0 items-center rounded-md bg-muted px-1.5 text-micro text-muted-foreground tabular-nums"
                >
                    <span aria-hidden="true">+{formatNumber(rest.length, locale)}</span>
                    <span className="sr-only">
                        {t("moreTags", { n: formatNumber(rest.length, locale), list: rest.join("، ") })}
                    </span>
                </span>
            ) : null}
        </span>
    );
}
DataGridCellTags.displayName = "DataGridCellTags";
