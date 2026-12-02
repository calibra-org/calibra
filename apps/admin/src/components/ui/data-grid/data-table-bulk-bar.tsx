"use client";

import {
    FLOATING_BAR_MOTION_CLASS,
    useEnterAnimatedOpen,
    useFrozenWhileClosing,
    useReservedScrollSpace,
} from "@raayti/panel-kit";
import { createContext, useContext, useEffect } from "react";

import { X } from "#/icons";
import { cn } from "#/lib/utils";

interface DataTableBulkBarProps {
    children: React.ReactNode;
    selectedCount: number;
    onClear: () => void;
    label: (count: number) => string;
    clearLabel: string;
}

/**
 * Whether the data table's selection is non-empty. `DataTable` keeps its bulk-actions renderer mounted
 * after the selection clears (handing it the last selection) so the bar can slide out and any dialog
 * opened from it can finish its exit animation; the bar reads its open state from here rather than
 * from that frozen `selectedCount`. `null` outside a `DataTable`.
 */
export const BulkBarOpenContext = createContext<boolean | null>(null);

/**
 * Floating action bar at the bottom-center of the viewport. Stays out of layout flow so the
 * table body never reshuffles when a row gets selected. Esc clears the selection. The container
 * uses logical centering (`start-1/2`) so it remains centered under RTL.
 *
 * It stays mounted while closed — sliding out on the shared floating-bar motion, `inert` so its
 * hidden buttons leave the tab order — and keeps showing the last count while it leaves.
 *
 * Light mode inverts it (`bg-foreground` / `text-background`). In dark mode an inverted pill is a
 * glaring off-white slab where `text-danger` drops under 3:1, so the bar re-points `--foreground` /
 * `--background` at the popover pair for itself and its children: the actions keep writing
 * `text-background` and `hover:bg-background/10`, and the bar renders as an elevated dark surface.
 * A destructive action reads `text-danger-border dark:text-danger`: the light tone step that keeps
 * 4.5:1 on the ink pill, and the dark tone text once the bar is the popover pair.
 */
export function DataTableBulkBar({ children, selectedCount, onClear, label, clearLabel }: DataTableBulkBarProps) {
    const hostOpen = useContext(BulkBarOpenContext);
    const open = hostOpen ?? selectedCount > 0;
    const shownCount = useFrozenWhileClosing(selectedCount, open);
    /** The host mounts the bar on the first selection; start it closed for a frame so it slides in. */
    const visible = useEnterAnimatedOpen(open) === true;
    useReservedScrollSpace();

    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClear();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onClear]);

    return (
        <div
            aria-hidden={!open}
            inert={!open}
            className="pointer-events-none fixed inset-x-0 bottom-6 z-(--z-sticky) flex justify-center px-4 fill-page:absolute fill-page:bottom-16"
        >
            <div
                data-state={visible ? "open" : "closed"}
                className={cn(
                    "flex max-w-full items-center gap-2 overflow-x-auto rounded-full bg-foreground px-3 py-1.5 text-background shadow-popover data-[state=open]:pointer-events-auto",
                    "dark:border dark:border-border dark:shadow-popover dark:[--background:var(--popover-foreground)] dark:[--foreground:var(--popover)]",
                    FLOATING_BAR_MOTION_CLASS,
                )}
            >
                <span className="whitespace-nowrap px-2 font-medium text-sm">{label(shownCount)}</span>
                <span className="h-5 w-px bg-background/20" aria-hidden="true" />
                <div className="flex items-center gap-1">{children}</div>
                <span className="h-5 w-px bg-background/20" aria-hidden="true" />
                <button
                    type="button"
                    onClick={onClear}
                    className="grid size-7 place-items-center rounded-full text-background/80 outline-none transition-colors duration-(--duration-fast) hover:bg-background/10 hover:text-background focus-visible:ring-2 focus-visible:ring-background motion-reduce:transition-none"
                    aria-label={clearLabel}
                >
                    <X className="size-4" aria-hidden="true" />
                </button>
            </div>
        </div>
    );
}
