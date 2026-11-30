/**
 * The bazaar pages already rendered from their composition. The product and listing pages join when
 * their builder migrates them (their manifest types are validated and editable meanwhile).
 */
export const RENDERED_PAGES = ["home"] as const;

/** The renderer modules `registry.ts` spreads (read by `registry.test.ts`); add a family's file here too. */
export const RENDERER_FILES = ["home/sections.tsx", "banners/sections.tsx"] as const;
