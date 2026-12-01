import { ownMap, type TemplateManifest } from "../../core/manifest";

import { BANNER_SECTIONS } from "./banners";
import { HOME_PAGE, HOME_SECTIONS } from "./home";
import { LISTING_PAGE, LISTING_SECTIONS } from "./listing";
import { PRODUCT_PAGE, PRODUCT_SECTIONS } from "./product";
import { BAZAAR_THEME } from "./theme";

const sections = ownMap(
    [...BANNER_SECTIONS, ...HOME_SECTIONS, ...PRODUCT_SECTIONS, ...LISTING_SECTIONS].map(
        (definition) => [definition.type, definition] as const,
    ),
);

/** The bazaar template's Composer registration: theme options, pages, section types, hard caps. */
export const BAZAAR_MANIFEST: TemplateManifest = {
    template: "bazaar",
    theme: BAZAAR_THEME,
    pages: ownMap([
        ["home", HOME_PAGE],
        ["product", PRODUCT_PAGE],
        ["listing", LISTING_PAGE],
    ]),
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
export {
    COLLECTION_RAIL,
    HOME_CLASSIC_SECTIONS,
    HOME_NEW_SECTIONS,
    HOME_PAGE,
    HOME_SECTIONS,
    SERVICE_BADGE_ICONS,
    SERVICE_BADGE_PRESETS,
    SERVICE_BADGES,
} from "./home";
export { LISTING_CARD_STYLES, LISTING_PAGE, LISTING_SECTIONS, LISTING_SORTS } from "./listing";
export { PDP_BADGE_ICONS, PDP_NAV_TYPES, PRODUCT_PAGE, PRODUCT_SECTIONS } from "./product";
export {
    bazaarType,
    defineSection,
    dividerFields,
    instance,
    SECTION_WIDTHS,
    type SectionWidth,
    sectionWidth,
    widthField,
} from "./shared";
export { BAZAAR_THEME } from "./theme";
