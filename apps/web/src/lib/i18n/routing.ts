import { SHOP_LOCALES } from "@raayti/composer/locales";
import type { Locale } from "@raayti/shared/i18n";
import { defineRouting } from "next-intl/routing";

const locales: readonly Locale[] = SHOP_LOCALES;

/**
 * Locale routing for the storefront. The languages are the shop's (`SHOP_LOCALES`: Persian
 * only for now, so `/en/…` is a 404); the first lives at `/`, any other under its prefix
 * (`localePrefix: "as-needed"`). Browser `Accept-Language` is ignored on purpose — the shop's
 * default wins and the header's locale switch is the only way to change it.
 */
export const routing = defineRouting({
    locales,
    defaultLocale: locales[0]!,
    localePrefix: "as-needed",
    localeDetection: false,
});
