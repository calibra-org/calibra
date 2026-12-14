/**
 * Every server-side message file, imported statically. Server renders must never `import()` a
 * catalog: under `next dev` a dynamic import inside a render compiles its lazy chunk on demand, and
 * the dev server's own bookkeeping for that compile (trace spans, build state) reads `Date.now()` in
 * the render's async context. When that lands in the static stage of a cached shell (after a server
 * HMR update re-evaluates every module) Next reports it as a blocking route ("encountered the
 * unstable value `Date.now()`"), blamed on whichever component first asked for the request config
 * (the segment's `loading.tsx`). Static imports are evaluated with the route's module graph, before
 * any render stage starts. Adding a file: import it here and list it in its map (the types refuse a
 * missing area).
 */

import type { Locale } from "@raayti/shared/i18n";

import enBazaarAccount from "../../../messages/bazaar/en/account.json";
import enBazaarAuth from "../../../messages/bazaar/en/auth.json";
import enBazaarBlog from "../../../messages/bazaar/en/blog.json";
import enBazaarCart from "../../../messages/bazaar/en/cart.json";
import enBazaarCatalog from "../../../messages/bazaar/en/catalog.json";
import enBazaarCheckout from "../../../messages/bazaar/en/checkout.json";
import enBazaarCommon from "../../../messages/bazaar/en/common.json";
import enBazaarHome from "../../../messages/bazaar/en/home.json";
import enBazaarPages from "../../../messages/bazaar/en/pages.json";
import enBazaarPdp from "../../../messages/bazaar/en/pdp.json";
import enBazaarShell from "../../../messages/bazaar/en/shell.json";
import faBazaarAccount from "../../../messages/bazaar/fa/account.json";
import faBazaarAuth from "../../../messages/bazaar/fa/auth.json";
import faBazaarBlog from "../../../messages/bazaar/fa/blog.json";
import faBazaarCart from "../../../messages/bazaar/fa/cart.json";
import faBazaarCatalog from "../../../messages/bazaar/fa/catalog.json";
import faBazaarCheckout from "../../../messages/bazaar/fa/checkout.json";
import faBazaarCommon from "../../../messages/bazaar/fa/common.json";
import faBazaarHome from "../../../messages/bazaar/fa/home.json";
import faBazaarPages from "../../../messages/bazaar/fa/pages.json";
import faBazaarPdp from "../../../messages/bazaar/fa/pdp.json";
import faBazaarShell from "../../../messages/bazaar/fa/shell.json";
import enComposerBanners from "../../../messages/composer/en/banners.json";
import enComposerCommon from "../../../messages/composer/en/common.json";
import enComposerDatePicker from "../../../messages/composer/en/date-picker.json";
import enComposerEditor from "../../../messages/composer/en/editor.json";
import enComposerLinks from "../../../messages/composer/en/links.json";
import enComposerSectionsContent from "../../../messages/composer/en/sections-content.json";
import enComposerSectionsFooter from "../../../messages/composer/en/sections-footer.json";
import enComposerSectionsHome from "../../../messages/composer/en/sections-home.json";
import enComposerSectionsListing from "../../../messages/composer/en/sections-listing.json";
import enComposerSectionsProduct from "../../../messages/composer/en/sections-product.json";
import enComposerSessionBar from "../../../messages/composer/en/session-bar.json";
import enComposerTheme from "../../../messages/composer/en/theme.json";
import faComposerBanners from "../../../messages/composer/fa/banners.json";
import faComposerCommon from "../../../messages/composer/fa/common.json";
import faComposerDatePicker from "../../../messages/composer/fa/date-picker.json";
import faComposerEditor from "../../../messages/composer/fa/editor.json";
import faComposerLinks from "../../../messages/composer/fa/links.json";
import faComposerSectionsContent from "../../../messages/composer/fa/sections-content.json";
import faComposerSectionsFooter from "../../../messages/composer/fa/sections-footer.json";
import faComposerSectionsHome from "../../../messages/composer/fa/sections-home.json";
import faComposerSectionsListing from "../../../messages/composer/fa/sections-listing.json";
import faComposerSectionsProduct from "../../../messages/composer/fa/sections-product.json";
import faComposerSessionBar from "../../../messages/composer/fa/session-bar.json";
import faComposerTheme from "../../../messages/composer/fa/theme.json";
import enBase from "../../../messages/en.json";
import faBase from "../../../messages/fa.json";

import type { BazaarMessageArea } from "./bazaar-areas";

export type Catalog = Record<string, unknown>;

/** The Composer's message files (`messages/composer/<locale>/<area>.json`). */
export type ComposerMessageArea =
    | "common"
    | "editor"
    | "theme"
    | "links"
    | "date-picker"
    | "sections-home"
    | "sections-product"
    | "sections-listing"
    | "sections-footer"
    | "sections-content"
    | "banners"
    | "session-bar";

const BASE: Record<Locale, Catalog> = { en: enBase, fa: faBase };

const BAZAAR: Record<Locale, Record<BazaarMessageArea, Catalog>> = {
    en: {
        common: enBazaarCommon,
        shell: enBazaarShell,
        home: enBazaarHome,
        catalog: enBazaarCatalog,
        pdp: enBazaarPdp,
        cart: enBazaarCart,
        checkout: enBazaarCheckout,
        account: enBazaarAccount,
        auth: enBazaarAuth,
        pages: enBazaarPages,
        blog: enBazaarBlog,
    },
    fa: {
        common: faBazaarCommon,
        shell: faBazaarShell,
        home: faBazaarHome,
        catalog: faBazaarCatalog,
        pdp: faBazaarPdp,
        cart: faBazaarCart,
        checkout: faBazaarCheckout,
        account: faBazaarAccount,
        auth: faBazaarAuth,
        pages: faBazaarPages,
        blog: faBazaarBlog,
    },
};

const COMPOSER: Record<Locale, Record<ComposerMessageArea, Catalog>> = {
    en: {
        common: enComposerCommon,
        editor: enComposerEditor,
        theme: enComposerTheme,
        links: enComposerLinks,
        "date-picker": enComposerDatePicker,
        "sections-home": enComposerSectionsHome,
        "sections-product": enComposerSectionsProduct,
        "sections-listing": enComposerSectionsListing,
        "sections-footer": enComposerSectionsFooter,
        "sections-content": enComposerSectionsContent,
        banners: enComposerBanners,
        "session-bar": enComposerSessionBar,
    },
    fa: {
        common: faComposerCommon,
        editor: faComposerEditor,
        theme: faComposerTheme,
        links: faComposerLinks,
        "date-picker": faComposerDatePicker,
        "sections-home": faComposerSectionsHome,
        "sections-product": faComposerSectionsProduct,
        "sections-listing": faComposerSectionsListing,
        "sections-footer": faComposerSectionsFooter,
        "sections-content": faComposerSectionsContent,
        banners: faComposerBanners,
        "session-bar": faComposerSessionBar,
    },
};

/** The app-wide catalog (`messages/<locale>.json`). */
export function baseMessages(locale: Locale): Catalog {
    return BASE[locale];
}

/** One bazaar area (`messages/bazaar/<locale>/<area>.json`). */
export function bazaarArea(locale: Locale, area: BazaarMessageArea): Catalog {
    return BAZAAR[locale][area];
}

/** One Composer area (`messages/composer/<locale>/<area>.json`). */
export function composerArea(locale: Locale, area: ComposerMessageArea): Catalog {
    return COMPOSER[locale][area];
}
