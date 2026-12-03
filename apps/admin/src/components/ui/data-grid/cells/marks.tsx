"use client";

import { useTranslations } from "next-intl";

import { Check } from "#/icons";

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
