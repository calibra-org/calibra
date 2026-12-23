/**
 * The cart page's geometry, shared by the real cart and its skeleton (`skeleton.tsx`) so the two
 * cannot drift. Plain constants in a file of their own: a value exported from a client module would
 * reach a server component as a reference, not a string.
 */

export const CART_PAGE = "pt-2 pb-32 lg:pt-6 lg:pb-12";
export const CART_TABS = "-mx-4 px-2 lg:mx-0 lg:px-0";
export const CART_PANEL = "pt-4";
export const CART_EMPTY = "pb-6";
/** The suggestion rails under the cart. */
export const CART_RAILS = "mt-2 flex flex-col gap-8 border-t border-divider pt-6 lg:mt-8";

/** The filled cart: the lines and, beside them from `lg`, the summary. */
export const CART_COLUMNS = "grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6";
export const CART_LINES = "min-w-0 lg:rounded-tile lg:border lg:border-divider lg:px-5";
export const CART_LINES_HEAD = "flex items-center justify-between gap-3 lg:pt-4";
export const CART_HEADING = "text-title-sm font-bold text-foreground";
export const CART_LINES_COUNT = "text-body-sm text-muted-foreground";

/** One line: the image over its stepper, and the details column. */
export const LINE_ITEM = "py-4";
export const LINE_ROW = "flex gap-3 lg:gap-5";
export const LINE_MEDIA = "flex w-26 shrink-0 flex-col items-center gap-3 lg:w-32";
export const LINE_IMAGE = "relative block aspect-square w-full overflow-hidden rounded-card bg-surface";
export const LINE_DETAILS = "flex min-w-0 flex-1 flex-col gap-1.5";
export const LINE_NAME = "text-body leading-7 font-medium text-foreground";
export const LINE_NOTE = "text-body-sm text-muted-foreground";
export const LINE_FOOT = "mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-2";

/** The summary column. */
export const SUMMARY_BAND = "band -mx-4 h-2 lg:hidden";
export const SUMMARY_CARD = "space-y-4 lg:rounded-tile lg:border lg:border-divider lg:p-5";
export const SUMMARY_NOTE = "flex items-start gap-2 text-body-sm text-muted-foreground";
export const SUMMARY_NOTE_ICON = "mt-1 size-4 shrink-0 text-accent-ink";
export const COUPON_CARD = "border-y border-divider px-4 py-1 lg:rounded-tile lg:border lg:px-5";
export const TRUST_LINE = "flex items-center justify-center gap-2 py-1 text-caption text-muted-foreground";

/** The money rows (cart and checkout summaries). */
export const MONEY_ROWS = "space-y-3 text-body";
export const MONEY_ROW = "flex items-baseline justify-between gap-4";
export const MONEY_TOTAL = "border-t border-divider pt-3";

/** The payable amount beside the primary button in the phone's fixed bar (cart and checkout). */
export const BAR_TOTAL = "flex shrink-0 flex-col items-end leading-tight";
