import bazaarShopLink from "./rules/bazaar-shop-link.js";
import borrowedColour from "./rules/borrowed-colour.js";
import composerClientImport from "./rules/composer-client-import.js";
import composerLazyBoundary from "./rules/composer-lazy-boundary.js";
import disabledSaysWhy from "./rules/disabled-says-why.js";
import fieldFontSize from "./rules/field-font-size.js";
import iconsViaProxy from "./rules/icons-via-proxy.js";
import logicalUtilities from "./rules/logical-utilities.js";
import marketingVioletScope from "./rules/marketing-violet-scope.js";
import noDirectSdkImports from "./rules/no-direct-sdk-imports.js";
import noFaTracking from "./rules/no-fa-tracking.js";
import noLiteralColour from "./rules/no-literal-colour.js";
import noNativeDateInput from "./rules/no-native-date-input.js";
import noPanelKitInWeb from "./rules/no-panel-kit-in-web.js";
import noPrimaryInChrome from "./rules/no-primary-in-chrome.js";
import noRawInternalPath from "./rules/no-raw-internal-path.js";
import noRawSpinnerIcon from "./rules/no-raw-spinner-icon.js";
import noRenderClock from "./rules/no-render-clock.js";
import noRequestApiInCache from "./rules/no-request-api-in-cache.js";
import noTokenAlpha from "./rules/no-token-alpha.js";
import oneLanguageFields from "./rules/one-language-fields.js";
import ordersListedScope from "./rules/orders-listed-scope.js";
import overlayOpenState from "./rules/overlay-open-state.js";
import panelHeavyLazyBoundary from "./rules/panel-heavy-lazy-boundary.js";
import personalReadInHole from "./rules/personal-read-in-hole.js";
import publicLoaderShape from "./rules/public-loader-shape.js";
import semanticTokens from "./rules/semantic-tokens.js";
import sheetsThroughRegistry from "./rules/sheets-through-registry.js";
import singlePrimaryAction from "./rules/single-primary-action.js";
import starColour from "./rules/star-colour.js";

/**
 * The Raayti lint plugin — ESLint-compatible rule modules that run on oxlint through the
 * `jsPlugins` entry in `.oxlintrc.json` and stay portable to ESLint's `RuleTester` for unit tests.
 *
 * Each rule encodes an invariant AGENTS.md already states in prose but nothing enforced:
 *
 * - `semantic-tokens` — raw Tailwind palette utilities never appear outside `globals.css`.
 *   The rule form of the retired `scripts/lint-tokens.mjs` scanner.
 * - `logical-utilities` — styling stays RTL-safe (`ms-*` / `me-*` / `text-start`), because
 *   both frontends default to Persian.
 * - `icons-via-proxy` — icons resolve through `#/icons`, never `lucide-react` directly.
 *   Replaces the Biome `noRestrictedImports` override.
 * - `no-panel-kit-in-web` — the storefront and the marketing site stay hand-written Tailwind and out of
 *   `@raayti/panel-kit`, which is for the operator panels only.
 * - `no-direct-sdk-imports` — API clients are built in `lib/api.ts`, the only place that forwards
 *   the active locale to the backend.
 * - `no-raw-spinner-icon` — loading states render the `<Spinner>` component, never a raw
 *   `Loader2` / `LoaderCircle` icon that ignores the size scale and does not spin.
 * - `overlay-open-state` — an overlay's `open` is a real open flag (never always-on, never derived
 *   from a nullable payload), so its exit animation plays with its content.
 * - `field-font-size` — storefront form fields render at 16px or more on touch screens, so iOS
 *   never zooms the page into a focused field.
 * - `composer-lazy-boundary` — the Composer editor and dnd-kit load only through the editor mounts'
 *   dynamic import, so shoppers download zero editor bytes.
 * - `composer-client-import` — no client module outside the lazy editor imports `@raayti/composer`.
 * - `panel-heavy-lazy-boundary` — the panels import recharts and tiptap only in their designated lazy
 *   modules, so neither lands in a route's first load.
 * - `bazaar-shop-link` — bazaar links go through `ShopLink` (prefetch on intent, through one shared gate).
 * - `no-request-api-in-cache` — a shared `'use cache'` scope never reads the request (cookies,
 *   headers, Draft Mode, session, ambient locale or tenant): one shopper's state would be cached
 *   for everyone.
 * - `public-loader-shape` — the public data layer imports nothing that reads the request, and every
 *   cached loader takes the tenant first, so the shop is part of every cache key.
 * - `no-render-clock` — the bazaar's server render code reads no clock or random value outside a
 *   `'use cache'` scope: in a cached page shell it is a runtime 500 the build cannot catch.
 * - `personal-read-in-hole` — a bazaar route component reads the shopper's data and search params
 *   only inside a live hole (`ShopperHole` / `LiveHole` / `<Suspense>`), so the page stays a cached
 *   shell and its navigation is instant.
 * - `no-native-date-input` — no native date / time inputs (Gregorian mask, AM/PM, the laptop's zone);
 *   dates and times go through the shared dialog pickers.
 * - `single-primary-action` — a module renders at most one filled primary button outside overlays,
 *   and the deprecated `variant="default"` is written `primary`.
 * - `no-primary-in-chrome` — the top bar, sidebar, Composer entry points and empty states render no
 *   primary at all, so the page header's primary is the one loud action.
 * - `no-token-alpha` — no opacity modifier on a semantic colour token (`bg-muted/40`); colour v2
 *   gives every tint its own step token.
 * - `star-colour` — stars (ratings, favourites, defaults) use the `star` token, never a status tone
 *   (`fill-warning`), so re-theming warnings never recolours a rating.
 * - `no-literal-colour` — no `black` / `white` utility and no colour literal (`rgb(…)`, `#hex`) in a
 *   class: a veil over a photo is `scrim`, a switch thumb `control-thumb`, and so on.
 * - `borrowed-colour` — a token keeps its meaning: drag and drop, unread, scroll-edge shades, border
 *   tokens as text, the `-foreground` of a solid on a pale fill and the required `*` each have a role.
 * - `one-language-fields` — admin forms edit shop content one language at a time: no text field pinned
 *   to a literal `lang`, no language-suffixed field name or label (`titleEn`, `t("descriptionFa")`).
 * - `no-raw-internal-path` — links come from the app's route table (`routes.<page>.generate(…)`), never
 *   a path string in an `href`, `router.push` / `replace`, `redirect` or `revalidatePath`.
 * - `sheets-through-registry` — record and sub-task sheets are URL sheets declared with `defineSheet`
 *   in the app's `#/lib/sheets`, never a sheet root opened from component state.
 * - `no-fa-tracking` — Persian text never takes letter-spacing, case transforms or justification.
 * - `marketing-violet-scope` — on raayti.com violet means action: violet classes only in the CTA,
 *   text-link, logo, mock and hero modules.
 * - `orders-listed-scope` — API queries over `orders` hide the unpaid order of a sales invoice.
 * - `disabled-says-why` — an unavailable admin button explains itself (`disabledReason`).
 */
const plugin = {
    meta: { name: "raayti" },
    rules: {
        "semantic-tokens": semanticTokens,
        "logical-utilities": logicalUtilities,
        "icons-via-proxy": iconsViaProxy,
        "no-panel-kit-in-web": noPanelKitInWeb,
        "no-direct-sdk-imports": noDirectSdkImports,
        "no-raw-spinner-icon": noRawSpinnerIcon,
        "overlay-open-state": overlayOpenState,
        "field-font-size": fieldFontSize,
        "composer-lazy-boundary": composerLazyBoundary,
        "panel-heavy-lazy-boundary": panelHeavyLazyBoundary,
        "composer-client-import": composerClientImport,
        "bazaar-shop-link": bazaarShopLink,
        "no-request-api-in-cache": noRequestApiInCache,
        "public-loader-shape": publicLoaderShape,
        "no-render-clock": noRenderClock,
        "no-native-date-input": noNativeDateInput,
        "personal-read-in-hole": personalReadInHole,
        "single-primary-action": singlePrimaryAction,
        "no-primary-in-chrome": noPrimaryInChrome,
        "no-token-alpha": noTokenAlpha,
        "one-language-fields": oneLanguageFields,
        "star-colour": starColour,
        "no-literal-colour": noLiteralColour,
        "borrowed-colour": borrowedColour,
        "no-raw-internal-path": noRawInternalPath,
        "sheets-through-registry": sheetsThroughRegistry,
        "no-fa-tracking": noFaTracking,
        "marketing-violet-scope": marketingVioletScope,
        "orders-listed-scope": ordersListedScope,
        "disabled-says-why": disabledSaysWhy,
    },
};

export default plugin;
