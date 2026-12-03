import type { ReactNode } from "react";

import { Skeleton } from "#/components/ui/skeleton";
import { cn } from "#/lib/utils";

import { ROW_HEIGHT_CLASS, SkeletonRowBody } from "./product-row";

/** Skeleton rows on a first load: enough to fill the list, all at the real row height. */
export const SKELETON_ROWS = 6;

/** A list section label (best sellers, results, recent); a first load reserves one so rows never move down. */
export const LABEL_HEIGHT_CLASS = "h-7";

/**
 * The popover's fixed box: 36rem wide, and a height that does not depend on what the list holds
 * (searching, loading, empty, an error and a versions step all fill the same box), so the popover
 * never resizes or jumps while it is open. The phone sheet sets its own fixed height instead.
 */
export const POPOVER_BOX_CLASS = "w-[36rem] max-w-[calc(100vw-2rem)]";

/** The popover is 33rem tall when there is room, never under 20rem. */
export const POPOVER_MAX_HEIGHT = 528;
const POPOVER_MIN_HEIGHT = 320;
/** Gap to the trigger (`sideOffset`) plus the collision padding. */
const POPOVER_MARGIN = 6 + 16;

/**
 * The popover height for a trigger at `rect`: as tall as the roomier side allows, within 20–33rem.
 * Computed once when it opens, so it fits (the search row is never pushed off screen) and then
 * stays put however the list changes.
 */
export function popoverHeight(rect: { top: number; bottom: number }, viewport: number): number {
    const room = Math.max(viewport - rect.bottom, rect.top) - POPOVER_MARGIN;
    return Math.round(Math.max(POPOVER_MIN_HEIGHT, Math.min(POPOVER_MAX_HEIGHT, room)));
}
export const SHEET_BOX_CLASS = "h-[88dvh]";

/** The panel fills its host's box. */
export function PanelFrame({ children, busy }: { children: ReactNode; busy?: boolean }) {
    return (
        <div data-slot="product-picker-panel" aria-busy={busy || undefined} className="flex h-full min-h-0 w-full flex-col">
            {children}
        </div>
    );
}

export function PanelFooter({ children }: { children: ReactNode }) {
    return (
        <div className="flex h-11 shrink-0 items-center gap-3 border-border border-t px-3 text-meta text-muted-foreground">
            {children}
        </div>
    );
}

/**
 * What the host shows while the panel's code downloads (first open only): the same search row,
 * filter row, skeleton rows and footer, so the real panel swaps in place.
 */
export function PanelPlaceholder() {
    return (
        <PanelFrame busy>
            <div className="flex shrink-0 flex-col gap-2 border-border border-b p-2">
                <Skeleton className="h-9 w-full rounded-md" />
                <div className="flex h-7 items-center gap-1.5">
                    <Skeleton className="h-6 w-16 rounded-md" />
                    <Skeleton className="h-6 w-16 rounded-md" />
                    <Skeleton className="h-6 w-20 rounded-md" />
                </div>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden p-1">
                <div aria-hidden="true" className={LABEL_HEIGHT_CLASS} />
                {Array.from({ length: SKELETON_ROWS }, (_, index) => (
                    <div key={index} className={cn("flex items-center gap-3 px-2", ROW_HEIGHT_CLASS)}>
                        <SkeletonRowBody />
                    </div>
                ))}
            </div>
            <PanelFooter>
                <span className="flex-1" />
                <Skeleton className="h-6 w-14 rounded-md" />
            </PanelFooter>
        </PanelFrame>
    );
}
