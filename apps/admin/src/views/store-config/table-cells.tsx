"use client";

import { useTranslations } from "next-intl";

import { Check } from "#/icons";

/**
 * Read-only boolean for config tables: a check for true, a muted dash for false. Replaces disabled
 * checkboxes, which read as controls the operator could tick and show nothing when false.
 */
export function BooleanMark({ value }: { value: boolean }) {
    const commonT = useTranslations("Common");
    if (value) {
        return (
            <span className="inline-flex text-success">
                <Check className="size-4" aria-hidden="true" />
                <span className="sr-only">{commonT("yes")}</span>
            </span>
        );
    }
    return (
        <span className="text-muted-foreground">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{commonT("no")}</span>
        </span>
    );
}

/** Machine identifier (gateway code, method slug, class slug) as an LTR mono chip, isolated from the RTL row. */
export function CodeChip({ children }: { children: string }) {
    return (
        <code className="inline-block rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground text-meta" dir="ltr">
            {children}
        </code>
    );
}
