import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/**
 * LTR island for machine strings inside RTL copy — shop slugs, plan keys, domains, invoice numbers,
 * references, IBANs, technical terms. `<bdi dir="ltr">` isolates it so neighbouring Persian never
 * reorders it, and the chip marks it as "a code" rather than stray Latin. `bare` drops the chip
 * where the context already reads as code (a domain column, a print layout, a heading).
 */
export function Code({
    children,
    bare = false,
    className,
    title,
}: {
    children: ReactNode;
    bare?: boolean;
    className?: string;
    /** Full value as a tooltip, for chips that may truncate. */
    title?: string;
}) {
    return (
        <bdi
            dir="ltr"
            title={title}
            className={cn(
                "inline-block max-w-full truncate align-middle font-mono text-[0.8125em] tabular-nums leading-normal",
                bare ? "" : "rounded bg-muted/70 px-1.5 text-muted-foreground",
                className,
            )}
        >
            {children}
        </bdi>
    );
}
