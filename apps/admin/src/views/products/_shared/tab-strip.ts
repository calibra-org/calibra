/**
 * Status-tab strip classes shared by the products and reviews lists. On phones the line tabs
 * outgrow the viewport, so the strip scrolls horizontally with a fade on the inline-end edge as the
 * scroll cue (mirrored under RTL); from `sm` up the tabs fit and the mask is dropped.
 */
export const tabStripClass =
    "overflow-x-auto [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_left,transparent,#000_1.5rem)] max-sm:rtl:[mask-image:linear-gradient(to_right,transparent,#000_1.5rem)]";

/** Lets the tab list size to its content inside {@link tabStripClass} while still spanning the row. */
export const tabStripListClass = "h-10 w-max min-w-full gap-6 px-0";
