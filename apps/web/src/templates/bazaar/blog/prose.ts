import type { PostBodyClasses } from "#/lib/content/post-body";

import { cn } from "../lib/cn";
import { FOCUS_RING } from "../ui/styles";

/**
 * The bazaar post body's reading recipe (blog spec §6.8): a 68-character column, a 2× line height,
 * generous heading rhythm with anchors that clear the sticky header, localized list markers,
 * scrollable tables and LTR code. Class strings only (Tailwind scans this folder), light only.
 */
export function postProseClasses(locale: string): PostBodyClasses {
    return {
        root: "mx-auto w-full max-w-[68ch] text-body leading-8 text-foreground lg:text-title-sm lg:leading-9",
        p: "mb-5 last:mb-0",
        h2: "group/heading mt-10 mb-3 scroll-mt-[calc(var(--sticky-top)+1rem)] text-title font-black text-foreground first:mt-0 lg:text-headline",
        h3: "group/heading mt-8 mb-2 scroll-mt-[calc(var(--sticky-top)+1rem)] text-title-sm font-bold text-foreground first:mt-0 lg:text-title",
        h4: "mt-6 mb-2 text-body font-bold text-foreground lg:text-title-sm",
        anchor: cn(
            "ms-2 rounded-control text-muted-foreground no-underline opacity-0 transition-opacity group-hover/heading:opacity-100 focus-visible:opacity-100 hover:text-accent-ink",
            FOCUS_RING,
        ),
        ul: "mb-5 list-disc space-y-1.5 ps-6 marker:text-accent-ink [&_ol]:mt-1.5 [&_ol]:mb-0 [&_ul]:mt-1.5 [&_ul]:mb-0",
        ol: cn(
            "mb-5 space-y-1.5 ps-6 marker:font-bold marker:text-accent-ink [&_ol]:mt-1.5 [&_ol]:mb-0 [&_ul]:mt-1.5 [&_ul]:mb-0",
            locale === "fa" ? "list-[persian]" : "list-decimal",
        ),
        li: "ps-1 [&>p]:mb-1.5 [&>p:last-child]:mb-0",
        quote: "my-7 border-s-4 border-accent ps-5 text-title-sm leading-9 font-medium text-foreground [&>p]:mb-2 lg:text-title",
        cite: "mt-2 text-body-sm font-normal text-muted-foreground before:content-['—_']",
        hr: "my-10 border-0 border-t border-divider",
        codeBlock: "my-6 overflow-hidden rounded-card border border-divider bg-muted text-start text-foreground",
        codeLabel: "border-b border-divider px-4 py-1.5 font-mono text-caption text-muted-foreground",
        pre: cn(
            "overflow-x-auto p-4 font-mono text-body-sm leading-6 whitespace-pre [tab-size:4]",
            FOCUS_RING,
            "focus-visible:ring-inset focus-visible:ring-offset-0",
        ),
        code: "rounded-[0.3rem] bg-muted px-1.5 py-0.5 font-mono text-[0.9em]",
        tableWrap: cn("my-6 overflow-x-auto rounded-card border border-divider", FOCUS_RING),
        table: "w-full border-collapse text-body-sm leading-6",
        th: "border-b border-divider bg-muted px-3 py-2 text-start font-bold [&>p]:mb-0",
        td: "border-b border-divider px-3 py-2 align-top [&>p]:mb-1 [&>p:last-child]:mb-0",
        link: cn("rounded-control font-medium text-accent-ink underline underline-offset-4 hover:no-underline", FOCUS_RING),
        strong: "font-bold",
        alignCenter: "text-center",
        alignEnd: "text-end",
    };
}
