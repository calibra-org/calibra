import type { SectionDefinition, TemplateManifest } from "../../core/manifest";

import { BANNER_SECTIONS } from "./banners";
import { HOME_PAGE, HOME_SECTIONS } from "./home";
import { LISTING_PAGE, LISTING_SECTIONS } from "./listing";
import { PRODUCT_PAGE, PRODUCT_SECTIONS } from "./product";
import { BAZAAR_THEME } from "./theme";

const sections: Record<string, SectionDefinition> = {};
for (const definition of [...BANNER_SECTIONS, ...HOME_SECTIONS, ...PRODUCT_SECTIONS, ...LISTING_SECTIONS]) {
    sections[definition.type] = definition;
}

/** The bazaar template's Composer registration: theme options, pages, section types, hard caps. */
export const BAZAAR_MANIFEST: TemplateManifest = {
    template: "bazaar",
    theme: BAZAAR_THEME,
    pages: { home: HOME_PAGE, product: PRODUCT_PAGE, listing: LISTING_PAGE },
    sections,
    limits: { maxSectionsPerPage: 25, maxDocumentBytes: 262_144 },
};

export {
    BANNER_PAIR,
    BANNER_SECTIONS,
    HERO,
    IMAGE_BANNER,
    LEGACY_PLACEMENTS,
    liveSlides,
    PROMO_TILES,
    readsOwnSlides,
    type SlideStatus,
    slideStatus,
    slidesFieldOf,
} from "./banners";
export { HOME_PAGE, HOME_SECTIONS } from "./home";
export { LISTING_PAGE, LISTING_SECTIONS, LISTING_SORTS } from "./listing";
export { PRODUCT_PAGE, PRODUCT_SECTIONS } from "./product";
export { bazaarType, defineSection, dividerFields, instance } from "./shared";
export { BAZAAR_THEME } from "./theme";
