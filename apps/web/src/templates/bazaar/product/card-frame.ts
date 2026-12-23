/**
 * The geometry of the product cards and rails, shared by the real components and their skeletons so
 * the two cannot drift. Plain constants in a file of their own: a value exported from a client
 * module would reach a server component as a reference, not a string.
 */

/** The card's outer box per variant (padding, gaps, direction). */
export const CARD_FRAME = {
    compact: "relative flex h-full flex-col gap-2 rounded-card bg-surface p-2",
    grid: "relative flex h-full flex-col gap-2 bg-surface p-3 lg:p-4",
    row: "relative flex gap-3 py-3",
    mini: "relative flex items-center gap-3 py-2",
} as const;

/** The image tile per variant. */
export const CARD_IMAGE_BOX = {
    compact: "aspect-square w-full",
    grid: "aspect-square w-full",
    row: "size-28",
    mini: "size-16",
} as const;

/** The name's type, and the lines it reserves per variant (the stacked cards always keep them all). */
export const CARD_TITLE = "text-body-sm leading-6 font-medium text-foreground";
export const CARD_TITLE_LINES = {
    compact: "line-clamp-2 h-12",
    grid: "line-clamp-2 h-12 lg:line-clamp-3 lg:h-18",
    row: "line-clamp-2",
    mini: "line-clamp-2",
} as const;

/** The details column beside the image, and the block that sticks to the end of the card. */
export const CARD_DETAILS = {
    row: "flex min-w-0 flex-1 flex-col gap-1.5",
    mini: "flex min-w-0 flex-1 flex-col gap-1",
} as const;
export const CARD_FOOT = "mt-auto flex flex-col items-stretch gap-1.5";

/** A price's type per size: the current price and the struck one. */
export const PRICE_SIZE = {
    sm: { price: "text-price-sm", old: "text-caption" },
    md: { price: "text-price", old: "text-caption" },
    lg: { price: "text-price-lg", old: "text-body-sm" },
} as const;
export const PRICE_STACK = "flex flex-col gap-0.5";
export const PRICE_CURRENT = "inline-flex items-baseline gap-1 font-bold text-foreground price-nums";
/** The struck-price row's height, kept whether or not there is a sale. */
export const PRICE_WAS_ROW = "min-h-5";

/** The width of a compact card in a rail. */
export const RAIL_ITEM = "w-38 lg:w-42";
/** A titled product rail: heading, optional note, cards. */
export const RAIL_SECTION = "flex flex-col gap-3";
export const RAIL_SECTION_BOXED = "lg:rounded-banner lg:border lg:border-divider lg:p-4";

/** The deals band: its gradient strip, the row inside, and the start block with the title. */
export const DEALS_BAND =
    "-mx-4 bg-linear-to-l from-deal to-deal-strong px-2 py-3 lg:mx-0 lg:rounded-banner lg:px-3 lg:py-4 rtl:bg-linear-to-r";
export const DEALS_ROW = "flex items-stretch gap-2";
export const DEALS_START =
    "flex w-28 shrink-0 flex-col items-center justify-center gap-2 px-1 text-center text-deal-foreground lg:w-36";
export const DEALS_TITLE = "text-title-sm leading-6 font-black";
