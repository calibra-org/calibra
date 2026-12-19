import { cn } from "#/lib/utils";

/**
 * The record-page geometry (`docs/detail-pages.md` §1.2) as class strings. `RecordPage` and the
 * route skeleton (`RecordPageSkeleton`) both draw from these, so nothing jumps when the record's data
 * replaces the `loading.tsx` boundary.
 */

/**
 * The three archetypes: A (main + a 20rem aside), B (one centred column) and the editor frame (a
 * document pane and an inspector pane filling the whole content pane, edge to edge).
 */
export type RecordArchetype = "split" | "single" | "editor";

/**
 * Page width per archetype, centred: 80rem for the split page, 48rem for the single column. The
 * editor frame has no cap: the shell's `<main>` drops its padding for it (`globals.css`, "The editor
 * frame") and the frame spans the pane.
 */
export const RECORD_WIDTH: Record<RecordArchetype, string> = {
    split: "mx-auto w-full max-w-[80rem]",
    single: "mx-auto w-full max-w-[48rem]",
    editor: "w-full",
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

/**
 * The editor frame (archetype `editor`, the blog post editor): a top bar across the whole pane with
 * one hairline under it, then the document pane and the inspector pane side by side from `xl`, each
 * scrolling on its own, parted by one vertical hairline that runs from the bar's hairline to the
 * bottom of the window. Below `xl` the panes stack and `<main>` scrolls (the bar sticks to its top).
 * The frame takes `<main>`'s height through the shell rule in `globals.css`.
 */
export const RECORD_EDITOR_FRAME = "flex min-w-0 flex-col xl:min-h-0 xl:flex-1";

/**
 * The top bar: the header (and a banner under it) on the inspector's 20px inset, the frame's one
 * horizontal hairline. The frame's lines are `border` (the card-edge weight), not `border-subtle`:
 * they are the edges of the panes, not rules inside one.
 */
export const RECORD_EDITOR_BAR =
    "sticky top-0 z-20 flex shrink-0 flex-col gap-3 border-sidebar-border border-b bg-background px-4 py-3 md:px-5 xl:static";

/** The two panes: stacked below `xl`, side by side (document first, so the inspector sits at the inline end) from it. */
export const RECORD_EDITOR_BODY = "flex min-w-0 flex-col xl:min-h-0 xl:flex-1 xl:flex-row";

/**
 * The document pane: the rest of the width, its own scroll. Both panes are `relative` so absolutely
 * positioned descendants (`sr-only` labels, block chrome) belong to the pane's scroll box, not to
 * `<main>`: otherwise they gave `<main>` hidden scrollable overflow, and a focus move after deleting a
 * block scrolled it, sliding the whole frame up out of view.
 */
export const RECORD_EDITOR_MAIN =
    "flex min-w-0 flex-col xl:relative xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overflow-x-hidden";

/**
 * The inspector pane: fixed width at the inline end, its own scroll, the frame's vertical hairline on
 * its inline start. Below `xl` it follows the document under a horizontal hairline.
 */
export const RECORD_EDITOR_ASIDE = cn(
    "flex min-w-0 flex-col border-sidebar-border border-t",
    "xl:relative xl:w-[21rem] xl:shrink-0 xl:overflow-y-auto xl:overflow-x-hidden xl:border-s xl:border-t-0",
);
