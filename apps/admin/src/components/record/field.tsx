import type { ReactNode } from "react";

import { Label } from "#/components/ui/label";
import { cn } from "#/lib/utils";

/** `aria-describedby` for the control a {@link Field} wraps: its error when there is one, else its hint. */
export function fieldDescribedBy(htmlFor: string, { error, hint }: { error?: ReactNode; hint?: ReactNode }): string | undefined {
    if (error !== undefined && error !== null && error !== false && error !== "") return `${htmlFor}-error`;
    if (hint !== undefined && hint !== null && hint !== false && hint !== "") return `${htmlFor}-hint`;
    return undefined;
}

export interface FieldProps {
    label: ReactNode;
    /** The control's `id`. Every control has a programmatic label; a placeholder is never the label. */
    htmlFor: string;
    required?: boolean;
    /** One muted line when the label alone is ambiguous. The error replaces it. */
    hint?: ReactNode;
    error?: ReactNode;
    /** `full` spans the whole row of a `FieldGrid` (names, titles, descriptions, URLs). */
    span?: "full";
    /** A `HelperTooltip` after the label (at most three per page: SKU, GTIN/EAN, slug, backorders). */
    labelAddon?: ReactNode;
    /** At the label row's inline end: a live counter, a small action. */
    labelEnd?: ReactNode;
    /** The form field name, so a failed submit can find a control without a matching `name` / `id`. */
    name?: string;
    className?: string;
    children: ReactNode;
}

/**
 * A labelled form control (`docs/detail-pages.md` §1.6, design-system §6.8): the label (`text-ui`
 * 500), the control 6px under it, then the hint or the error (`text-meta`). Required fields get a muted
 * `*`, not a red one. Give the control `id={htmlFor}`, `aria-invalid` and
 * `aria-describedby={fieldDescribedBy(htmlFor, { error, hint })}`.
 */
export function Field({
    label,
    htmlFor,
    required = false,
    hint,
    error,
    span,
    labelAddon,
    labelEnd,
    name,
    className,
    children,
}: FieldProps) {
    const hasError = error !== undefined && error !== null && error !== false && error !== "";
    const hasHint = !hasError && hint !== undefined && hint !== null && hint !== false && hint !== "";
    return (
        <div data-field={name} className={cn("flex min-w-0 flex-col gap-1.5", span === "full" && "col-span-full", className)}>
            <div className="flex min-h-5 items-center gap-1">
                <Label htmlFor={htmlFor} className="font-medium text-foreground text-ui">
                    {label}
                    {required && (
                        <span aria-hidden="true" className="ms-0.5 text-required">
                            *
                        </span>
                    )}
                </Label>
                {labelAddon}
                {labelEnd}
            </div>
            {children}
            {hasError && (
                <p id={`${htmlFor}-error`} className="text-danger text-meta">
                    {error}
                </p>
            )}
            {hasHint && (
                <p id={`${htmlFor}-hint`} className="text-meta text-muted-foreground">
                    {hint}
                </p>
            )}
        </div>
    );
}

/**
 * Pairs short fields (`docs/detail-pages.md` §1.6): two columns from `md` (three with `cols={3}` for
 * dimensions and the like). Prices, quantities, dates, codes and selects take one column; names,
 * titles, descriptions and URLs pass `span="full"`.
 */
export function FieldGrid({ cols = 2, className, children }: { cols?: 1 | 2 | 3; className?: string; children: ReactNode }) {
    return (
        <div className={cn("grid grid-cols-1 gap-4", cols === 2 && "md:grid-cols-2", cols === 3 && "sm:grid-cols-3", className)}>
            {children}
        </div>
    );
}
