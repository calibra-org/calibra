import { ownMap, type PageDefinition, type TemplateManifest } from "../../core/manifest";

import { BANNER_SECTIONS } from "./banners";
import { CONTENT_SECTIONS } from "./content";
import { CONTENT_PAGE_DEFINITION } from "./content-page";
import { BAZAAR_SITE, FOOTER_SECTIONS, FOOTER_ZONE } from "./footer";
import { HOME_PAGE, HOME_SECTIONS } from "./home";
import { LISTING_PAGE, LISTING_SECTIONS } from "./listing";
import { LOGIN_PAGE } from "./login";
import { PRODUCT_PAGE, PRODUCT_SECTIONS } from "./product";
import { BAZAAR_THEME } from "./theme";

const sections = ownMap(
    [...BANNER_SECTIONS, ...HOME_SECTIONS, ...PRODUCT_SECTIONS, ...LISTING_SECTIONS, ...FOOTER_SECTIONS, ...CONTENT_SECTIONS].map(
        (definition) => [definition.type, definition] as const,
    ),
);

/** A page under the shop chrome shows the site-wide footer last (the focused sign-in page has no footer). */
const withFooter = (page: PageDefinition): PageDefinition => ({ ...page, zones: [...page.zones, FOOTER_ZONE] });

/** The bazaar template's Composer registration: theme options, pages, the site footer, section types, hard caps. */
export const BAZAAR_MANIFEST: TemplateManifest = {
    template: "bazaar",
    theme: BAZAAR_THEME,
    pages: ownMap([
        ["home", withFooter(HOME_PAGE)],
        ["product", withFooter(PRODUCT_PAGE)],
        ["listing", withFooter(LISTING_PAGE)],
        ["login", LOGIN_PAGE],
    ]),
    sections,
    site: BAZAAR_SITE,
    contentPage: CONTENT_PAGE_DEFINITION,
    limits: { maxSectionsPerPage: 25, maxDocumentBytes: 262_144 },
};

export {
    BANNER_PAIR,
    BANNER_SECTIONS,
    HERO,
    IMAGE_BANNER,
    liveSlides,
    PROMO_TILES,
    type SlideStatus,
    slideStatus,
    slidesFieldOf,
} from "./banners";
export {
    CONTACT_DETAILS,
    CONTACT_NOTE_MAX,
    CONTENT_MAIN_ACCEPTS,
    CONTENT_REUSED,
    CONTENT_SECTIONS,
    FAQ,
    FAQ_TITLE_MAX,
    PAGE_HEADING,
    PAGE_HEADING_INTRO_MAX,
    PAGE_HEADING_TITLE_MAX,
    RICH_TEXT,
    SPACER,
} from "./content";
export { CONTENT_PAGE_DEFINITION } from "./content-page";
export { CONTENT_PRESETS, contentPreset } from "./content-presets";
export {
    BAZAAR_SITE,
    DEFAULT_FOOTER_COLUMNS,
    FOOTER_ABOUT,
    FOOTER_ABOUT_MAX,
    FOOTER_CONTACT,
    FOOTER_LINKS,
    FOOTER_MAX_COLUMNS,
    FOOTER_MAX_LINKS,
    FOOTER_PROMISES,
    FOOTER_SEALS,
    FOOTER_SECTIONS,
    FOOTER_SOCIAL,
    FOOTER_ZONE,
} from "./footer";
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
export { LOGIN_LAYOUTS, LOGIN_PAGE, type LoginLayout } from "./login";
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
