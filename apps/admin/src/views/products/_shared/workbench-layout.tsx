"use client";

import { type ReactNode, useEffect, useRef } from "react";

import { cn } from "#/lib/utils";

/**
 * Two-column `inspector + list` grid shared by the taxonomy workbenches. The split only kicks in
 * at `xl`: below it a fixed-width inspector would starve the list (names and slugs vanish at
 * 1024px), so everything stacks in a single column. Both children carry `min-w-0` so a wide table
 * can never push the column past the viewport.
 */
export const workbenchGridClass =
    "grid grid-cols-1 gap-5 xl:grid-cols-[360px_minmax(0,1fr)] xl:fill-page:min-h-0 xl:fill-page:flex-1 xl:fill-page:grid-rows-[minmax(0,1fr)]";

/**
 * The list card beside the inspector. On a `<FillPage>` at `xl` (two columns) the grid row takes the
 * height left under the page header and the card fills it; its {@link workbenchScrollClass} region
 * scrolls. Stacked (below `xl`) the inspector sits above the list, so the page scrolls instead.
 */
export const workbenchListClass =
    "flex min-w-0 flex-col gap-3 rounded-2xl border border-border/60 bg-card p-4 shadow-sm xl:fill-page:min-h-0";

/**
 * The rows region of a workbench list: in two-column fill mode it takes the card's remaining height
 * and scrolls (both axes) under a sticky header; elsewhere it only scrolls sideways.
 */
export const workbenchScrollClass =
    "custom-scrollbar overflow-x-auto xl:fill-page:min-h-0 xl:fill-page:flex-1 xl:fill-page:overflow-auto xl:fill-page:[&_thead]:sticky xl:fill-page:[&_thead]:top-0 xl:fill-page:[&_thead]:z-10 xl:fill-page:[&_thead]:bg-card";

/** Query matching the stacked (single-column) layout of {@link workbenchGridClass}. */
const STACKED_QUERY = "(max-width: 1279.98px)";

interface WorkbenchAsideProps {
    /** `true` while nothing is selected or being drafted — the inspector only shows its empty pitch. */
    idle: boolean;
    /** Identity of the row being inspected; a change scrolls the stacked inspector into view. */
    focusKey: number | string | null;
    children: ReactNode;
}

/**
 * Inspector column. When idle it is hidden below `xl` so the list leads on narrow screens (the
 * header's add button still opens a draft). When a row is selected on a stacked layout, the
 * inspector sits above the list, so it scrolls itself into view instead of opening off-screen.
 */
export function WorkbenchAside({ idle, focusKey, children }: WorkbenchAsideProps) {
    const ref = useRef<HTMLElement>(null);

    useEffect(() => {
        if (idle || typeof window === "undefined") return;
        if (!window.matchMedia(STACKED_QUERY).matches) return;
        ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, [idle, focusKey]);

    return (
        <aside
            ref={ref}
            className={cn(
                "min-w-0 scroll-mt-20 xl:sticky xl:top-6 xl:block xl:self-start",
                /** Fill mode: the inspector scrolls on its own beside the list instead of sticking to the page. */
                "custom-scrollbar xl:fill-page:static xl:fill-page:max-h-full xl:fill-page:overflow-y-auto",
                idle && "hidden",
            )}
        >
            {children}
        </aside>
    );
}
