/**
 * The class strings that decide where things sit on the blog's pages, shared by the real parts and
 * their loading placeholders (`skeletons.tsx`), so a placeholder can never drift from what replaces
 * it. Colours and states stay with each component.
 */

/** The index and the archives: breadcrumbs, heading, chips, posts. */
export const LIST_PAGE = "flex flex-col gap-5 py-4 pb-bottom-nav lg:gap-8 lg:py-6";
export const LIST_TITLE = "text-headline font-black text-foreground lg:text-display";
export const LIST_KICKER = "text-body-sm font-medium text-muted-foreground";
export const LIST_DESCRIPTION = "max-w-[68ch] text-body leading-7 text-muted-foreground";
export const LIST_COUNT = "text-body-sm text-muted-foreground";

/** The chip row, bleeding to the screen's edges on a phone. */
export const CHIPS_NAV = "-mx-4 overflow-x-auto scrollbar-none px-4 lg:mx-0 lg:px-0.5";
export const CHIPS_ROW = "flex gap-2 pt-0.5 pb-1";

/** The grid of post cards: one column on phones, two on tablets, three from `lg`. */
export const POST_GRID = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3";

/** A post card (`PostCard`): the grid's card, and the pinned post's hero beside its cover from `lg`. */
export const CARD_BOX = "rounded-card border border-divider bg-surface";
export const CARD_COVER = "aspect-[16/10] w-full";
export const CARD_TEXT = "flex min-w-0 flex-1 flex-col gap-2";
export const CARD_PAD = "p-4";
export const CARD_TITLE = "text-title-sm";
export const CARD_EXCERPT = "text-body-sm leading-6";
export const CARD_META = "text-caption";
export const HERO = {
    card: "lg:flex-row",
    cover: "lg:w-3/5",
    text: "lg:justify-center lg:p-8",
    title: "lg:text-headline lg:leading-9",
} as const;

/** A post's page: the breadcrumbs over the article sheet and, from `lg`, the side column. */
export const POST_PAGE = "pt-4 pb-4 lg:pt-6";
export const POST_WIDTH = "mx-auto w-full max-w-[72rem]";
export const POST_CRUMBS = "mb-4 lg:mb-5";
export const POST_COLUMNS = "grid grid-cols-1 gap-6";
export const POST_COLUMNS_ASIDE = "lg:grid-cols-[minmax(0,1fr)_17rem] xl:grid-cols-[minmax(0,1fr)_18.5rem]";
export const POST_SHEET = "min-w-0 sm:rounded-card sm:border sm:border-divider sm:bg-surface sm:p-6 lg:p-8 xl:px-10";
export const POST_KICKER = "text-meta";
export const POST_TITLE =
    "mt-3 font-heading text-article-h1 font-bold text-balance text-foreground lg:text-article-h1-lg xl:text-article-h1-xl";
export const POST_EXCERPT = "mt-3 text-article text-pretty text-muted-foreground";
export const POST_BYLINE = "mt-6 flex items-center gap-3 border-y border-divider py-4";
export const POST_AVATAR = "size-10 shrink-0 rounded-full";
export const POST_AUTHOR = "text-[0.9375rem] leading-6 font-bold text-foreground";
export const POST_COVER = "mt-6";
/** The frame of a product-shot cover (square or tall): the picture whole on white, at 2:1. */
export const POST_COVER_SHOT = { ratio: "2", box: "border border-divider bg-surface" } as const;
export const POST_BODY = "mt-6 lg:mt-8";
/** The posts under the sheet. */
export const POST_END = "mt-8 flex flex-col gap-10 lg:mt-10";

/** A box of the post's side column, and one product row in it. */
export const ASIDE_BOX = "rounded-card border border-divider bg-surface p-2 pt-4";
export const ASIDE_TITLE = "mb-1 px-2 text-meta font-bold text-foreground";
export const ASIDE_ROW = "flex items-center gap-3 rounded-control p-2";
export const ASIDE_ROW_IMAGE = "size-12 shrink-0 rounded-control";
export const ASIDE_ROW_KIND = "text-caption leading-5";
export const ASIDE_ROW_NAME = "text-meta leading-6 font-bold";
