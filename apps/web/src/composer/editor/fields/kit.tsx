"use client";

import type { FieldDefinition } from "@calibra/composer";
import type { ReactNode } from "react";

import { useLabel } from "../a11y/labels";
import { cn } from "../ui";

/** The DOM id of a field's control (labels and messages point at it). */
export const fieldId = (sectionId: string | null, field: FieldDefinition) => `cmp-${sectionId ?? "page"}-${field.key}`;

/**
 * One settings row: label (with an optional control at the row's end, e.g. the fa / en switch),
 * the control, then the help line or the error. The error is announced and the control should
 * carry `aria-invalid` + `aria-describedby={`${id}-message`}`.
 */
export function FieldShell({
    id,
    field,
    error,
    end,
    hint,
    children,
    as = "label",
}: {
    id: string;
    field: FieldDefinition;
    error?: string | null;
    end?: ReactNode;
    hint?: ReactNode;
    children: ReactNode;
    /** `legend`-like heading for a group of controls (radio swatches) instead of a `<label for>`. */
    as?: "label" | "heading";
}) {
    const label = useLabel();
    const title = label(field.label);
    const help = hint ?? (field.help ? label(field.help) : null);
    return (
        <div className="flex flex-col gap-1.5" data-field={field.key}>
            <div className="flex min-h-6 items-center justify-between gap-2">
                {as === "label" ? (
                    <label htmlFor={id} className="text-body-sm font-bold text-foreground">
                        {title}
                    </label>
                ) : (
                    <span id={`${id}-label`} className="text-body-sm font-bold text-foreground">
                        {title}
                    </span>
                )}
                {end}
            </div>
            {children}
            {error ? (
                <p id={`${id}-message`} role="alert" className="text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : help ? (
                <p id={`${id}-message`} className={cn("text-caption text-muted-foreground")}>
                    {help}
                </p>
            ) : null}
        </div>
    );
}
