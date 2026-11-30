import { createCn } from "@calibra/shared";

/**
 * The bazaar's class composer: `cn()` from `@calibra/shared`, taught the template's custom type,
 * shadow and radius scales (`styles.css`), so `text-accent-foreground text-body` keeps both classes.
 * Every bazaar component imports `cn` from here, never from `@calibra/shared` directly.
 */
export const cn = createCn({
    text: ["caption", "body-sm", "body", "field", "title-sm", "title", "headline", "display", "price-sm", "price", "price-lg"],
    shadow: ["xs", "header", "card-hover", "float", "popover", "bar"],
    radius: ["control", "card", "tile", "banner", "sheet", "pill"],
});
