import type { PostBodyClasses } from "#/lib/content/post-body";

import { cn } from "../lib/cn";
import { FOCUS_RING } from "../ui/styles";

/**
 * Every block the body can let grow into the page's gutters from `xl` (`data-wide`: tables of four
 * columns or more, full-width pictures, three-column galleries, product rails): 4rem each side, but
 * only when the post has no side panel (`data-aside="no"` on the `group/post` article). With the
 * table of contents 3rem past the column's end edge a symmetric breakout would run under it, and a
 * one-sided one would push titles off the column's start edge, so there every block keeps the column.
 */
export const WIDE_BLOCK = "xl:group-data-[aside=no]/post:[&>[data-wide]]:-mx-16";

/**
 * The bazaar post body's reading recipe (blog spec §5): a 40rem column, 17/18px type on a 2× line
 * height, headings in the shop's heading face with a rhythm that clears the sticky header, a lede,
 * no Persian italic (emphasis is weight; English keeps its italic), accent-ink links with a quiet underline, localized list
 * markers, scrollable tables with numeric cells set tabular, and LTR code. Class strings only
 * (Tailwind scans this folder), light only.
 */
export function postProseClasses(locale: string): PostBodyClasses {
    /**
     * No `first:mt-0` here: an anchored heading sits alone in its `headingWrap`, where it is always
     * the first child. The body's first block loses its top margin through the root instead.
     */
    const heading = "scroll-mt-[calc(var(--sticky-top)+2rem)] font-heading text-balance text-foreground";
    return {
        root: cn(
            "w-full text-article text-foreground lg:text-article-lg",
            locale === "fa" && "[font-synthesis-style:none]",
            "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
            WIDE_BLOCK,
        ),
        p: "mb-6 text-pretty",
        lede: "mb-6 text-[1.125rem] leading-[1.95] text-pretty text-foreground lg:text-[1.1875rem]",
        headingWrap: "group/heading relative first:*:mt-0",
        h2: cn(heading, "mt-14 mb-4 text-article-h2 font-extrabold lg:mt-16 lg:text-article-h2-lg"),
        h3: cn(heading, "mt-10 mb-3 text-article-h3 font-bold lg:text-article-h3-lg"),
        h4: "mt-8 mb-2 text-article-h4 font-bold text-balance text-accent-ink first:mt-0 lg:text-article-lg",
        anchor: cn(
            "absolute top-0 -start-9 hidden w-7 justify-center rounded-control font-heading font-bold text-border-strong no-underline opacity-0 transition-opacity lg:flex",
            "text-article-h2-lg group-has-[h3]/heading:text-article-h3-lg",
            "group-hover/heading:opacity-100 hover:text-accent-ink focus-visible:opacity-100",
            FOCUS_RING,
        ),
        ul: "my-6 list-disc ps-6 marker:text-accent-ink [&_ol]:mt-2 [&_ol]:mb-0 [&_ul]:mt-2 [&_ul]:mb-0 [&>li+li]:mt-2",
        ol: cn(
            "my-6 ps-6 marker:font-bold marker:text-accent-ink [&_ol]:mt-2 [&_ol]:mb-0 [&_ul]:mt-2 [&_ul]:mb-0 [&>li+li]:mt-2",
            locale === "fa" ? "list-[persian]" : "list-decimal",
        ),
        li: "ps-1 [&>p]:mb-2 [&>p:last-child]:mb-0",
        quote: cn(
            "relative my-10 ps-6 font-heading text-[1.25rem] leading-[1.75] font-bold text-balance text-foreground lg:text-[1.5rem]",
            "before:absolute before:inset-y-1 before:start-0 before:w-[3px] before:rounded-full before:bg-accent",
            "[&>p]:mb-2 [&>p:last-of-type]:mb-0",
        ),
        cite: "mt-3 block font-sans text-meta font-normal text-muted-foreground before:content-['—_']",
        hr: "mx-auto my-14 w-24 border-0 border-t-2 border-divider",
        code: "rounded-[0.3rem] bg-muted px-1.5 py-0.5 font-mono text-[0.875em] [box-decoration-break:clone]",
        codeShort: "whitespace-nowrap",
        codeLong: "[overflow-wrap:anywhere]",
        tableWrap: cn(
            "my-8 overflow-x-auto overscroll-x-contain rounded-card ring-1 ring-divider scroll-shadow-x lg:my-10",
            FOCUS_RING,
        ),
        table: "w-full border-collapse text-[0.9375rem] leading-7",
        th: "min-w-[7rem] border-b border-divider bg-muted px-4 py-3 text-start align-bottom font-bold whitespace-nowrap text-foreground [&>p]:mb-0",
        td: cn(
            "min-w-[7rem] border-b border-divider px-4 py-3 align-top first:min-w-[9.5rem] first:font-bold [tr:last-child>&]:border-b-0",
            "[&>p]:mb-1 [&>p:last-child]:mb-0",
        ),
        tdNumeric: "text-end whitespace-nowrap price-nums [&>p]:whitespace-nowrap",
        thNumeric: "text-end!",
        link: cn(
            "rounded-control font-medium text-accent-ink underline decoration-accent/40 decoration-[1.5px] underline-offset-[0.4em] transition-colors [text-decoration-skip-ink:none] hover:decoration-accent",
            FOCUS_RING,
        ),
        strong: "font-bold text-foreground",
        em: locale === "fa" ? "font-semibold text-foreground not-italic" : "italic",
        u: "underline decoration-foreground/50 decoration-1 underline-offset-[0.45em] [text-decoration-skip-ink:none]",
        s: "line-through decoration-foreground/60",
        alignCenter: "text-center",
        alignEnd: "text-end",
    };
}
