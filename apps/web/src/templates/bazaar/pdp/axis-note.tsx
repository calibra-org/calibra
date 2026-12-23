"use client";

import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { useFrozenWhileClosing } from "#/templates/bazaar/lib/overlay";

/**
 * The line under an axis that says in words why some of its options are crossed out. It opens and
 * closes in place, so the page below glides instead of jumping, and is announced when it changes.
 */
export function AxisNote({ children }: { children: ReactNode }) {
    const open = Boolean(children);
    const shown = useFrozenWhileClosing(children, open);
    return (
        <div
            className={cn(
                "grid transition-[grid-template-rows,opacity] duration-300 ease-(--ease-morph) motion-reduce:transition-none",
                open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0",
            )}
            inert={!open}
        >
            <div className="min-h-0 overflow-hidden">
                <div
                    role="status"
                    className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1.5 pt-2 text-body-sm text-muted-foreground"
                >
                    {shown}
                </div>
            </div>
        </div>
    );
}
