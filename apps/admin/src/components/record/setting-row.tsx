import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

export interface SettingRowProps {
    /** The `Switch` or `Checkbox`, with `id={htmlFor}` (and `aria-describedby={`${htmlFor}-hint`}` when hinted). */
    control: ReactNode;
    label: ReactNode;
    hint?: ReactNode;
    htmlFor: string;
    className?: string;
}

/**
 * A switch or checkbox with its label (`docs/detail-pages.md` §1.6). The control sits at the inline
 * start, right beside its label and hint, never 780px away at the far end of a `justify-between` row.
 * Stack several in a `divide-y divide-border-subtle` group.
 */
export function SettingRow({ control, label, hint, htmlFor, className }: SettingRowProps) {
    return (
        <div data-slot="setting-row" className={cn("flex", className)}>
            <div className="flex max-w-[40rem] items-start gap-3">
                <div className="flex h-5 shrink-0 items-center">{control}</div>
                <div className="flex min-w-0 flex-col gap-0.5">
                    <label htmlFor={htmlFor} className="cursor-pointer font-medium text-foreground text-ui">
                        {label}
                    </label>
                    {hint !== undefined && (
                        <p id={`${htmlFor}-hint`} className="text-meta text-muted-foreground">
                            {hint}
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
}

/** A `divide-y` group of {@link SettingRow}s, each with 12px above and below. */
export function SettingRowGroup({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <div
            className={cn(
                "flex flex-col divide-y divide-border-subtle [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0",
                className,
            )}
        >
            {children}
        </div>
    );
}
