/** Checkout's geometry, shared by the real page and its skeleton (`skeleton.tsx`) so they cannot drift. */

export const CHECKOUT_PAGE = "pb-40 lg:pb-12";
export const CHECKOUT_COLUMNS = "grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6";
export const CHECKOUT_STEPS = "min-w-0 space-y-4";

/** The guest's "sign in" line. */
export const SIGN_IN_ROW =
    "-mx-4 flex items-center gap-3 border-b-8 border-band px-4 pb-4 lg:mx-0 lg:rounded-tile lg:border lg:border-divider lg:p-4";
export const SIGN_IN_LINK = "shrink-0 rounded-control px-2 py-1 text-body-sm font-bold text-accent-ink";

/** The address section. */
export const SECTION_LINK = "inline-flex items-center gap-0.5 rounded-control px-1 py-1 text-body-sm font-bold text-accent-ink";
export const CHOSEN_ADDRESS = "rounded-tile border border-accent-ink/50 bg-accent-soft/40 p-4";
export const CHOSEN_ADDRESS_TITLE = "mb-2 text-caption font-bold text-accent-ink";
export const SIGNED_IN_AS = "mt-3 text-caption text-muted-foreground";
export const NEW_ADDRESS = "mt-2 text-body-sm font-bold text-accent-ink";

/** The shipment section. */
export const ITEM_COUNT = "rounded-pill bg-muted px-2 py-0.5 text-caption font-bold text-muted-foreground";
export const ITEM_THUMBS = "relative -mx-4 mb-3 flex gap-2 overflow-x-auto scrollbar-none px-4 pt-0.5 pb-1.5 lg:mx-0 lg:px-0.5";
export const ITEM_THUMB = "relative size-18 shrink-0 rounded-card border border-divider bg-surface";
export const RATES_TITLE = "mb-1 text-body-sm font-bold text-foreground";
export const RATES_NOTE = "rounded-card bg-muted px-4 py-3 text-body-sm text-muted-foreground";

/** The summary card. */
export const ORDER_CARD = "space-y-4 lg:rounded-tile lg:border lg:border-divider lg:p-5";
export const ORDER_HEAD = "flex items-baseline justify-between gap-3";
export const ORDER_TITLE = "text-title-sm font-bold text-foreground";
export const ORDER_EDIT = "text-body-sm font-bold text-accent-ink";
export const ORDER_TERMS = "flex items-start gap-2 text-caption leading-5 text-muted-foreground";

/** The result pages' copyable order number. */
export const ORDER_NUMBER_BOX =
    "mx-auto flex w-fit items-center gap-3 rounded-tile border border-dashed border-border-strong bg-muted px-4 py-2.5";
export const ORDER_NUMBER_TEXT = "text-title font-black tracking-wider text-foreground tabular-nums";
export const ORDER_NUMBER_ICON = "grid size-8 place-items-center rounded-control";
