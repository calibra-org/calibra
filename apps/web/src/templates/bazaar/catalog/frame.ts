import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "../ui/styles";

/**
 * The geometry of the listing and the category landing, shared by the real components and their
 * skeletons so the two cannot drift. Plain constants in a file of their own: a value exported from a
 * client module would reach a server component as a reference, not a string.
 */

/** The page column of a listing (`Container`). */
export const LISTING_PAGE = "flex flex-col gap-3 py-3 lg:gap-4 lg:py-5";
/** The page column of a category landing (`Container`). */
export const LANDING_PAGE = "flex flex-col gap-5 py-3 lg:gap-8 lg:py-5";

/** The title block: name, then the product count. */
export const PAGE_HEAD = "flex flex-col gap-1";
export const PAGE_TITLE = "text-title font-black text-foreground lg:text-headline";
export const PAGE_COUNT = "text-body-sm text-muted-foreground tabular-nums";
export const LANDING_HEAD = "flex items-end justify-between gap-3";

/** The sidebar beside the results, and the results column. */
export const LISTING_COLUMNS =
    "lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[18rem_minmax(0,1fr)]";
export const LISTING_SIDE = "hidden lg:block lg:self-stretch";
export const LISTING_RESULTS = "flex min-w-0 flex-col gap-3";
/** Chips above the results (sub-categories, related categories): one scrolling line on phones. */
export const CHIP_LINE = "-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none lg:mx-0 lg:flex-wrap lg:px-0";
/** The strip after the grid ("you saw all N", a retry). */
export const RESULTS_FOOT = "flex min-h-16 items-center justify-center py-4 text-body-sm text-muted-foreground";

/** The phone chip bar (sort, filters, facets). */
export const CHIP_BAR =
    "sticky top-(--sticky-top) z-sticky-bar -mx-4 border-b border-divider bg-surface/95 px-4 py-2 backdrop-blur-sm lg:hidden";
export const CHIP_BAR_ROW = "-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none";
export const CHIP_BAR_DIVIDER = "my-1 w-px shrink-0 bg-divider";
/** How many attribute facets get their own chip in the phone bar (the rest live in the sheet). */
export const ATTRIBUTE_CHIPS = 2;

/** The desktop sort row. */
export const SORT_BAR = "flex min-h-12 items-center gap-4 border-b border-divider";
export const SORT_LABEL = "flex shrink-0 items-center gap-1.5 text-body-sm font-bold text-foreground";
export const SORT_TABS = "flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scrollbar-none";
export const SORT_COUNT = "shrink-0 text-body-sm text-muted-foreground tabular-nums";

/** One sort option: the current one in the accent with an underline. */
export function sortTabClasses(selected: boolean): string {
    return cn(
        "relative h-12 rounded-control px-2.5 text-body-sm whitespace-nowrap transition-colors",
        FOCUS_RING,
        selected
            ? "font-bold text-accent-ink after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-pill after:bg-accent"
            : "text-muted-foreground hover:text-foreground",
    );
}

/**
 * The desktop filter panel. Its height is capped to the viewport below its own top: `--filters-top`
 * is where a listing with only breadcrumbs and a title puts it (header, page padding, the two lines
 * and their gaps); a page with more above sets its own. `useViewportFit` keeps the cap exact while
 * the page scrolls; starting from the right one, the panel does not shrink when it takes over.
 */
export const FILTER_PANEL =
    "sticky top-[calc(var(--sticky-top)+1rem)] flex max-h-[calc(100dvh-var(--filters-top,13.375rem)-1rem)] min-h-60 flex-col overflow-hidden rounded-banner border border-divider bg-surface transition-[top]";
export const FILTER_HEAD = "flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-divider px-4";
export const FILTER_TITLE = "flex items-center gap-2 text-title-sm font-bold text-foreground";
export const FILTER_BODY =
    "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2 scroll-shadow-y scrollbar-thin [scrollbar-gutter:stable]";
/** `--filters-top` under the deals band and its category tabs. */
export const FILTERS_BELOW_DEALS = "[--filters-top:23.25rem]";
/** `--filters-top` under a collection's picture and description. */
export const FILTERS_BELOW_INTRO = "[--filters-top:21.375rem]";
/** `--filters-top` under one line of chips. */
export const FILTERS_BELOW_CHIPS = "[--filters-top:16.375rem]";

/** The price filter: the two amount rows, the slider, the span's ends. */
export const PRICE_FILTER = "flex flex-col gap-3";
export const PRICE_FIELDS = "flex flex-col gap-2";
export const PRICE_FIELD_LABEL = "inline-block min-w-7";
export const PRICE_ENDS = "flex justify-between gap-2 text-caption text-muted-foreground tabular-nums";

/** Sub-category tiles: one scrolling row on phones, a wrapping grid from `lg`. */
export const TILES_ROW =
    "-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 scrollbar-none lg:mx-0 lg:grid lg:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] lg:gap-4 lg:overflow-visible lg:px-0";

/** The ranked best sellers: columns of three rows. */
export const RANKED_SECTION = "flex flex-col gap-3 lg:rounded-banner lg:border lg:border-divider lg:p-4";
export const RANKED_ITEM = "w-[82%] sm:w-80 lg:w-[calc((100%-1.5rem)/4)]";
export const RANKED_COLUMN = "flex flex-col divide-y divide-divider lg:border-e lg:border-divider lg:pe-3";
export const RANKED_ROWS = 3;
