import { createCn } from "@raayti/shared";

/**
 * The landing's `cn()`: `@raayti/shared`'s class composer told about this design system's font-size
 * and shadow names, so `text-mk-body text-muted-foreground` keeps both classes (plain
 * `tailwind-merge` reads an unknown `text-<name>` as a colour and drops one). Server components
 * only: a client island composes its classes by hand, so `tailwind-merge` never ships to the browser.
 */
export const cn = createCn({
    text: [
        "mk-display-1",
        "mk-display-2",
        "mk-display-3",
        "mk-title",
        "mk-title-sm",
        "mk-lede",
        "mk-body",
        "mk-small",
        "mk-label",
        "mk-caption",
        "mk-button-lg",
        "mk-button-sm",
        "micro",
        "meta",
        "ui",
        "body",
        "heading",
        "page",
        "kpi",
    ],
    shadow: ["xs", "popover", "modal", "mk-frame", "mk-shot", "mk-float"],
});
