import { createCn } from "@raayti/shared";

/**
 * The bazaar's class composer: `cn()` from `@raayti/shared`, taught the template's custom type,
 * shadow and radius scales (`styles.css`), so `text-accent-foreground text-body` keeps both classes.
 * Every bazaar component imports `cn` from here, never from `@raayti/shared` directly.
 */
export const cn = createCn({
    text: [
        "caption",
        "body-sm",
        "body",
        "field",
        "title-sm",
        "title",
        "headline",
        "display",
        "price-sm",
        "price",
        "price-lg",
        "meta",
        "article",
        "article-lg",
        "lede",
        "lede-lg",
        "article-h1",
        "article-h1-lg",
        "article-h1-xl",
        "article-h2",
        "article-h2-lg",
        "article-h3",
        "article-h3-lg",
        "article-h4",
        "card-title",
        "card-title-lg",
        "lead-title",
        "lead-title-lg",
        "masthead",
        "masthead-lg",
    ],
    shadow: ["xs", "header", "card-hover", "float", "popover", "bar"],
    radius: ["control", "card", "tile", "banner", "sheet", "pill"],
});
