/**
 * The bazaar pages rendered from their composition (home, the product page's details + rails, the
 * category landing + above-grid zones, the merchant's content pages).
 */
export const RENDERED_PAGES = ["home", "product", "listing", "content"] as const;

/** The renderer modules `registry.ts` spreads (read by `registry.test.ts`); add a family's file here too. */
export const RENDERER_FILES = [
    "home/sections.tsx",
    "banners/sections.tsx",
    "product/sections.tsx",
    "listing/sections.tsx",
    "footer/sections.tsx",
    "content/sections.tsx",
] as const;
