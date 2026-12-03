/**
 * The content column: the operator panels' pages are centred in a column no wider than a cap, so a
 * very wide screen gets page background on both sides instead of a dashboard stretched to 2500px.
 * The rules live in `./content-width.css`; this module is the typed surface.
 */

/** The caps, in rem. Mirrors `--content-max` and the fill-page / `list` cap in `./content-width.css`. */
export const CONTENT_MAX = {
    /** Documents — dashboard, analytics, settings, record pages, design, templates: 1536px. */
    document: 96,
    /** List / grid pages (`FillPage`): 1792px. */
    list: 112,
} as const;

/**
 * Marks the shell's scroll container (`<main>`). Give it `px-4` for phones; from `md` its inline
 * padding becomes the 24px gutter or half of what the cap leaves, whichever is larger (an unlayered
 * rule, so it beats any `md:px-*`).
 */
export const CONTENT_SHELL_ATTRIBUTE = "data-content-shell";

/**
 * The attribute a page sets (anywhere inside `<main>`) to pick a different cap. Its rules live in
 * `content-width-options.css`, which a panel must import (the admin does; the console doesn't yet).
 */
export const CONTENT_WIDTH_ATTRIBUTE = "data-content-width";

/**
 * `document` (the default for plain pages), `list` (the default for a `FillPage`), or `full` — no cap,
 * for a page that genuinely needs the whole screen. A section whose tabs mix the two kinds (analytics,
 * whose stock report is a fill page; store configuration, whose sent-messages log is one) pins one
 * width in its layout so switching tabs never changes the column.
 */
export type ContentWidth = "document" | "list" | "full";

/**
 * Props that set a page's content width: spread them on the page's (or the section layout's) root.
 * An explicit width wins over a `FillPage`'s automatic `list`.
 *
 * ```tsx
 * <div {...contentWidthProps("document")} className="…">
 * ```
 */
export function contentWidthProps(width: ContentWidth): { [CONTENT_WIDTH_ATTRIBUTE]: ContentWidth } {
    return { [CONTENT_WIDTH_ATTRIBUTE]: width };
}

/** Props for the shell's `<main>`. */
export const contentShellProps = { [CONTENT_SHELL_ATTRIBUTE]: "" } as const;
