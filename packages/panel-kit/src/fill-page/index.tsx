import { cn } from "@calibra/shared";
import type { ComponentProps } from "react";

/**
 * When fill mode is active: at least `md` wide and 40rem (640px) tall. Below it a table squeezed
 * into what is left of the viewport is worse than page scroll, so the page scrolls as a document.
 * Mirrors the media query of the `fill-host` / `fill-page` variants in `./fill-page.css`.
 */
export const FILL_PAGE_MEDIA = "(min-width: 48rem) and (min-height: 40rem)";

/**
 * The page shell's scroll container (`<main>`) and every flex ancestor between it and the
 * viewport-pinned frame. While it holds a fill page it becomes a flex column so the page takes
 * exactly its height. It keeps `overflow-y: auto`: if a page breaks the flex chain it degrades to
 * plain page scroll instead of clipping. The `!` padding beats the inline padding a floating bulk
 * bar reserves for itself on document pages — inside a fill page that bar docks in the card.
 */
export const fillHostClass = "fill-host:flex fill-host:flex-col fill-host:pb-6!";

/**
 * The one child of a fill page that takes the height that is left (the table card, the list
 * workbench) and hands it on to its own children as a flex column. Nest it until you reach the
 * element that scrolls, then use {@link fillScrollClass} there.
 */
export const fillGrowClass = "fill-page:flex fill-page:min-h-0 fill-page:flex-1 fill-page:flex-col";

/**
 * The element that scrolls inside the grown card. Fill mode gives it the card's remaining height;
 * inside a fill page at any size it drops a viewport-guessing `max-height` cap (below the fill
 * breakpoint the page scrolls instead, and a `calc(100dvh - …)` cap would squeeze it to nothing).
 */
export const fillScrollClass = "fill-page:min-h-0 fill-page:flex-1 in-fill-page:max-h-none";

/**
 * A `StableHeight` / `useStableHeight` frame on a fill page. The flex height already keeps the
 * pager anchored, so the frame's reserved full-page `min-height` (an inline style) must not push it
 * past the card: the important `min-h-0` overrides it while fill mode is active.
 */
export const fillFrameClass = `${fillGrowClass} fill-page:min-h-0!`;

/**
 * Root of a list page whose table takes the remaining viewport height. Title, tabs and toolbar sit
 * at the top at their natural height; mark the one child that should take the rest with
 * {@link fillGrowClass} (the admin data grid and the console list frame do this themselves). The
 * shell's `<main>` switches to fill layout through `:has([data-fill-page])`, so this works from
 * server and client components alike, with no context or height measuring.
 *
 * Use it for list / table / grid pages only. Documents — dashboards, reports, settings forms,
 * detail pages — keep normal page scroll.
 */
export function FillPage({ className, ...props }: ComponentProps<"section">) {
    return <section data-fill-page="" className={cn("flex flex-col fill-page:min-h-0 fill-page:flex-1", className)} {...props} />;
}
FillPage.displayName = "FillPage";
