import { cn } from "#/lib/utils";

/**
 * The record-page geometry (`docs/detail-pages.md` §1.2) as class strings. `RecordPage` and the
 * route skeleton (`RecordPageSkeleton`) both draw from these, so nothing jumps when the record's data
 * replaces the `loading.tsx` boundary.
 */

/** The two archetypes: A (main + a 20rem aside) and B (one centred column). */
export type RecordArchetype = "split" | "single";

/** Page width per archetype, centred: 80rem for the split page, 48rem for the single column. */
export const RECORD_WIDTH: Record<RecordArchetype, string> = {
    split: "mx-auto w-full max-w-[80rem]",
    single: "mx-auto w-full max-w-[48rem]",
};

/** The page's vertical rhythm: header, banner and body are 16px apart. */
export const RECORD_STACK = "flex flex-col gap-4";

/**
 * The split grid. Two columns from `xl` (1280px): below that a 320px aside would leave the main
 * column under 420px. `min-w-0` on each child stops the implicit `auto` track from overflowing.
 */
export const RECORD_GRID = "grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] [&>*]:min-w-0";

/**
 * The main column. Below `xl` it is `display: contents`, so its cards join the grid as siblings of
 * the aside's cards and the fixed phone order (§1.2) can interleave them.
 */
export const RECORD_MAIN = "contents xl:flex xl:flex-col xl:gap-4";

/**
 * The aside column. Below `xl` it is `display: contents` like the main column. From `xl` it is a
 * column that sticks under the record header while it fits the viewport (`data-fits`, set by
 * `RecordPage`), so a short aside travels with the reader instead of leaving a blank band. `top-12`
 * counts from `<main>`'s 20px padding, so it lands 16px under the compact sticky header.
 */
export const RECORD_ASIDE = cn(
    "contents xl:flex xl:flex-col xl:gap-4 xl:self-start",
    "xl:data-[fits=true]:sticky xl:data-[fits=true]:top-12",
);

/** The lead card leads the phone order (header, banner, lead, main …) and the aside on desktop. */
export const RECORD_LEAD = "order-first xl:order-none";

/** Activity is always the last thing on a phone, after the remaining aside cards. */
export const RECORD_ACTIVITY = "order-last xl:order-none";

/** The single-column body. */
export const RECORD_SINGLE = "flex flex-col gap-4";
