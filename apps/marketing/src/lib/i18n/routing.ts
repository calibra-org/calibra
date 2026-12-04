import type { Locale } from "@raayti/shared/i18n";
import { defineRouting } from "next-intl/routing";

/**
 * The marketing site's locales: a subset of `@raayti/shared/i18n`. v1 is Persian only (no `/en`, no
 * hreflang; README decision C24), so the list has one entry and every page lives at its bare path.
 */
export const marketingLocales = ["fa"] as const satisfies readonly Locale[];

export type MarketingLocale = (typeof marketingLocales)[number];

/**
 * Locale routing for raayti.com. `localeDetection: false` and `localeCookie: false` keep the proxy
 * from reading `Accept-Language` or setting `NEXT_LOCALE`: the site sets no cookies at all, and the
 * same static document is served to everyone.
 */
export const routing = defineRouting({
    locales: marketingLocales,
    defaultLocale: "fa",
    localePrefix: "as-needed",
    localeDetection: false,
    localeCookie: false,
});
