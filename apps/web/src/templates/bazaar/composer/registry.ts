import type { RendererRegistry } from "#/composer/runtime/types";

import { BANNER_RENDERERS } from "./banners/sections";
import { FOOTER_RENDERERS } from "./footer/sections";
import type { HomeShell } from "./home/context";
import { HOME_RENDERERS } from "./home/sections";

export { RENDERED_PAGES } from "./registry-pages";

/** A content page's renderers (its own sections + the reused ones), keyed by type. */
export { CONTENT_RENDERERS } from "./content/sections";

/**
 * Every bazaar section type the storefront can render, keyed by type. Each page builder adds its
 * renderers here (one spread per family, and the module in `RENDERER_FILES`). `registry.test.ts`
 * fails when a manifest type of a rendered page has no renderer, or a renderer has no manifest type.
 */
export const BAZAAR_RENDERERS: RendererRegistry<HomeShell> = {
    ...BANNER_RENDERERS,
    ...HOME_RENDERERS,
    ...FOOTER_RENDERERS,
};
