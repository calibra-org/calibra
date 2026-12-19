/**
 * The table of contents' scroll-spy rule, pure so it is tested without a browser. The spy reads each
 * heading's distance from the top of the viewport on every animation frame it scrolls and asks this
 * which entry the reader is in.
 */

/** How far under the sticky header the reading line sits (px): a heading is "entered" once it rises above it. */
export const READING_LINE_OFFSET = 96;

/** The page bottom is "reached" within this many pixels, so the last short section can still be marked. */
export const BOTTOM_SLACK = 4;

/**
 * The id of the section the reader is in: the last heading whose top has risen to the reading line,
 * `null` while the reader is still above the first one, and the last heading once the page is
 * scrolled to the bottom (a short closing section never reaches the line). `tops` are the headings'
 * `getBoundingClientRect().top` values in document order.
 */
export function activeHeadingId(
    headings: readonly { id: string; top: number }[],
    readingLine: number,
    atBottom: boolean,
): string | null {
    if (headings.length === 0) return null;
    if (atBottom) return headings[headings.length - 1]!.id;
    let active: string | null = null;
    for (const heading of headings) {
        if (heading.top > readingLine) break;
        active = heading.id;
    }
    return active;
}

/** Whether the page is scrolled to its bottom (within {@link BOTTOM_SLACK}). */
export function isAtBottom(scrollY: number, viewportHeight: number, scrollHeight: number): boolean {
    return scrollY > 0 && scrollY + viewportHeight >= scrollHeight - BOTTOM_SLACK;
}
