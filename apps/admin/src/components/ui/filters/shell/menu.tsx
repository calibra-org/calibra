"use client";

/**
 * The desktop master–detail shell. `Filters.Menu` owns the popover plus the shell's view state
 * (active facet, focus handoffs); `Filters.MenuTrigger` is the button that opens it, composed from
 * `TriggerIcon` / `TriggerLabel` / `Count`; `Filters.MenuPanel` is the two-pane popup. Base UI's
 * Popover manages focus and dismissal — the shell layers the rail↔pane keyboard handoff on top.
 */
import { type ReactElement, type ReactNode } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Filter } from "#/icons";
import { cn } from "#/lib/utils";

import { useFiltersState } from "../filters.context";

import { ShellProvider } from "./shell-context";
import { useShellState } from "./use-shell-state";

/** Props for `Filters.Menu`. */
export interface MenuProps {
    /** The shell parts — `Filters.MenuTrigger` and `Filters.MenuPanel`. */
    children?: ReactNode;
    /** The facet the detail pane opens on. Defaults to the first composed `Filters.RailItem`. */
    defaultFacet?: string;
}

/** The popover shell: owns the shell state and hosts the trigger + two-pane panel. */
export function FiltersMenu({ children, defaultFacet }: MenuProps): ReactElement {
    const shell = useShellState(defaultFacet);
    return (
        <Popover>
            <ShellProvider value={shell}>{children}</ShellProvider>
        </Popover>
    );
}

/** The button that opens the menu. Compose its icon, label, and count. */
export function FiltersMenuTrigger({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return (
        <PopoverTrigger
            render={(props) => (
                <button
                    type="button"
                    {...props}
                    data-slot="filters-menu-trigger"
                    className={cn(
                        "inline-flex h-7 items-center gap-2 rounded-md border border-input bg-field px-2.5 text-ui outline-none transition-colors",
                        "hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
                        className,
                    )}
                >
                    {children}
                </button>
            )}
        />
    );
}

/** The trigger's leading glyph. */
export function FiltersTriggerIcon({ className }: { className?: string }): ReactElement {
    return <Filter className={cn("size-3.5", className)} aria-hidden="true" />;
}

/** The trigger's label. */
export function FiltersTriggerLabel({ children, className }: { children?: ReactNode; className?: string }): ReactElement {
    return (
        <span data-part="label" className={className}>
            {children}
        </span>
    );
}

/**
 * The applied-rule count. Renders nothing at rest so the trigger stays quiet, and a
 * visually-hidden sentence carries the same information to assistive tech.
 */
export function FiltersCount({
    className,
    label,
}: {
    className?: string;
    /** Formats the screen-reader sentence, e.g. `(n) => \`${n} filters applied\``. */
    label?: (count: number) => string;
}): ReactElement | null {
    const { applied } = useFiltersState("Count");
    const count = applied.length;
    if (count === 0) return null;
    return (
        <>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <span
                data-part="count"
                aria-hidden="true"
                className={cn(
                    "grid min-w-4 place-items-center rounded-sm bg-selected px-1 font-medium text-[10px] text-selected-foreground tabular-nums",
                    className,
                )}
            >
                {count}
            </span>
            {label !== undefined ? <span className="sr-only">{label(count)}</span> : null}
        </>
    );
}

/** The elevated two-pane panel: the category rail beside the detail pane, over an optional footer. */
export function FiltersMenuPanel({
    children,
    className,
    label,
}: {
    children?: ReactNode;
    className?: string;
    /** Accessible name for the panel region. */
    label: string;
}): ReactElement {
    return (
        <PopoverContent
            aria-label={label}
            data-slot="filters-menu"
            align="start"
            className={cn("w-[min(34rem,calc(100vw-2rem))] overflow-hidden p-0", className)}
        >
            {children}
        </PopoverContent>
    );
}
