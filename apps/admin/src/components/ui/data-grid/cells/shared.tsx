import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/** The thin em-dash every cell renders for "expected but missing". */
export const EMDASH = "—";

/** `null`, `undefined` and `""` are the empty case. */
export function isBlank(value: unknown): value is null | undefined | "" {
    return value === null || value === undefined || value === "";
}

/** Kind 12, the empty cell: a muted `—` (blank instead where empty is the column's norm). */
export function MutedEmpty() {
    return <span className="text-muted-foreground">{EMDASH}</span>;
}

/** The secondary-line style every two-line cell uses (restraint rule 4): small, muted, truncated. */
export const SECONDARY_LINE_CLASS = "block truncate text-meta text-muted-foreground";

/**
 * A primary line over a muted secondary line. A plain-string secondary gets a `title` so its full
 * text sits one hover away when truncated.
 */
export function CellStack({ primary, secondary, className }: { primary: ReactNode; secondary: ReactNode; className?: string }) {
    return (
        <span className={cn("flex min-w-0 flex-col", className)}>
            {primary}
            {secondary === null || secondary === undefined || secondary === false ? null : (
                <span className={SECONDARY_LINE_CLASS} title={typeof secondary === "string" ? secondary : undefined}>
                    {secondary}
                </span>
            )}
        </span>
    );
}
