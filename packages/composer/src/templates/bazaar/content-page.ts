import { CONTENT_PAGE, type ContentPageDefinition } from "../../core/manifest";
import { CONTENT_PAGE_HINTS } from "../../core/page";

import { CONTENT_MAIN_ACCEPTS } from "./content";
import { CONTENT_PRESETS } from "./content-presets";
import { FOOTER_ZONE } from "./footer";

/**
 * The bazaar content page definition: one `main` zone of content sections (no minimum: a new blank
 * page starts with a heading only), then the site-wide footer. Content pages get more sections than
 * fixed pages (a policy is long) and a smaller document budget (each page is its own document).
 */
export const CONTENT_PAGE_DEFINITION: ContentPageDefinition = {
    key: CONTENT_PAGE,
    label: "composer.pages.content",
    sample: "content",
    zones: [{ key: "main", label: "composer.zones.main", locked: false, accepts: CONTENT_MAIN_ACCEPTS, min: 0 }, FOOTER_ZONE],
    settings: [],
    hints: CONTENT_PAGE_HINTS,
    defaultComposition: () => ({ zones: { main: [] }, settings: {} }),
    limits: { maxSectionsPerPage: 40, maxDocumentBytes: 196_608 },
    presets: CONTENT_PRESETS,
};
