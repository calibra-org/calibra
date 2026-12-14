/**
 * The stored-HTML contract of the rich-text editor, shared by the editor's nodes, its sanitizer and
 * (by hand, in `apps/web/src/lib/sanitize-html.ts`) the storefront's allowlist. Pure data, no
 * tiptap import, so the page's static graph can read it without pulling the editor in.
 *
 * ```html
 * <h2 style="text-align: center">…</h2>               p / h2 / h3 / h4, text-align start | center | end
 * <figure data-size="medium" data-align="center">      an image block
 *   <img src="https://media…/a.webp" alt="…" width="1200" height="800">
 *   <figcaption>…</figcaption>                         optional
 * </figure>
 * <table><tbody><tr><th>…</th></tr><tr><td colspan="2">…</td></tr></tbody></table>
 * ```
 */

/** Image widths: about a third, two thirds, or the whole column. */
export const IMAGE_SIZES = ["small", "medium", "full"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];
export const DEFAULT_IMAGE_SIZE: ImageSize = "full";

/** Where a narrower image sits in the column; logical, so it follows the text direction. */
export const IMAGE_ALIGNS = ["start", "center", "end"] as const;
export type ImageAlign = (typeof IMAGE_ALIGNS)[number];
export const DEFAULT_IMAGE_ALIGN: ImageAlign = "center";

/** Paragraph and heading alignment; logical values so an RTL description never stores `left`. */
export const TEXT_ALIGNS = ["start", "center", "end"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];

/** Heading levels the editor offers; the page's `<h1>` is the product name. */
export const HEADING_LEVELS = [2, 3, 4] as const;
export type HeadingLevel = (typeof HEADING_LEVELS)[number];

/** Upper bound for an image's stored `width` / `height` (the media pipeline caps uploads at 2000px). */
export const MAX_IMAGE_DIMENSION = 10_000;

/** Largest `colspan` / `rowspan` kept on a table cell. */
export const MAX_CELL_SPAN = 50;

export function isImageSize(value: unknown): value is ImageSize {
    return typeof value === "string" && (IMAGE_SIZES as readonly string[]).includes(value);
}

export function isImageAlign(value: unknown): value is ImageAlign {
    return typeof value === "string" && (IMAGE_ALIGNS as readonly string[]).includes(value);
}

export function isTextAlign(value: unknown): value is TextAlign {
    return typeof value === "string" && (TEXT_ALIGNS as readonly string[]).includes(value);
}

/** `"1200"` → 1200; anything that is not a whole number in range → `null`. */
export function parseDimension(value: unknown, max = MAX_IMAGE_DIMENSION): number | null {
    const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
    if (!/^\d{1,6}$/.test(text)) return null;
    const number = Number(text);
    return number >= 1 && number <= max ? number : null;
}

/**
 * The `text-align` value of an inline `style`, when it is one the contract allows. Everything else in
 * the declaration list (fonts, colours, margins pasted from Word) is ignored.
 */
export function textAlignOf(style: string | null | undefined): TextAlign | null {
    if (!style) return null;
    const match = /(?:^|;)\s*text-align\s*:\s*([a-z-]+)\s*(?:!important\s*)?(?:;|$)/i.exec(style);
    const value = match?.[1]?.toLowerCase();
    return isTextAlign(value) ? value : null;
}

/** Image `src` values the contract keeps: absolute http(s) or a site path. Never `data:` / `blob:`. */
export function isAllowedImageSrc(src: string | null | undefined): src is string {
    if (!src) return false;
    const value = src.trim();
    if (value.startsWith("//")) return false;
    return /^https?:\/\/[^\s]+$/i.test(value) || /^\/[^\s]*$/.test(value);
}
