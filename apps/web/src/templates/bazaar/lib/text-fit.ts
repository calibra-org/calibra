/**
 * Whether a text (a product description, the footer's about line) is short enough to show whole,
 * decided on the server. `Expandable` can only measure in the browser: until then it shows "read
 * more", and a short text would lose it (and pull the page up) after the page is there. Estimates, on
 * the safe side: a text that might not fit keeps the clamp and its measured toggle. Pure.
 */

/** Characters that surely fit one line of body text at each breakpoint's narrowest width. */
const LINE_CHARS = { phone: 44, desktop: 100, wide: 130 } as const;
const LINE_REM = 1.75;
/** The space between two blocks: a heading's (the safe guess), and the usual one (`.bz-rich-text > * + *`). */
const GAP_REM = 1.1;
export const PARAGRAPH_GAP_REM = 0.744;

/** A text's height in rem at a line length, or `null` when it holds something no text rule can size. */
export function textHeight(html: string, lineChars: number, gap = GAP_REM): number | null {
    if (/<(img|table|figure|video|iframe|pre|hr)\b/i.test(html)) return null;
    /** Line breaks count only in plain text; between tags they are just the source's layout. */
    const lineBreak = html.includes("<") ? /<br\s*\/?>/i : /\n/;
    const blocks = html
        .split(/<\/(?:p|h[1-6]|li|blockquote|div)>/i)
        .map((block) => block.split(lineBreak).map((line) => line.replace(/<[^>]+>/g, "").trim()))
        .filter((lines) => lines.some((line) => line !== ""));
    const lines = blocks.flat().reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / lineChars)), 0);
    return lines * LINE_REM + Math.max(0, blocks.length - 1) * gap;
}

/** Where a text fits whole: phones, from `lg`, from `xl`. */
export type TextFit = Record<keyof typeof LINE_CHARS, boolean>;

/** Per breakpoint, whether the whole text (`leading-7`) fits in `rem`. */
export function textFits(html: string, rem: number): TextFit {
    const fits = (chars: number) => {
        const height = textHeight(html, chars);
        return height !== null && height <= rem;
    };
    return { phone: fits(LINE_CHARS.phone), desktop: fits(LINE_CHARS.desktop), wide: fits(LINE_CHARS.wide) };
}
