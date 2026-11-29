import { isLocale, type Locale, locales } from "@calibra/shared/i18n";
import { defineRouting } from "next-intl/routing";

function resolveDefaultLocale(): Locale {
    const fromEnv = process.env.NEXT_PUBLIC_DEFAULT_LOCALE;
    return fromEnv && isLocale(fromEnv) ? fromEnv : "fa";
}

/**
 * Locale routing for the storefront. Persian is the default and lives at `/`; English lives under
 * `/en/…` (`localePrefix: "as-needed"`). Browser `Accept-Language` is ignored on purpose — the shop's
 * default wins and the header's locale switch is the only way to change it.
 */
export const routing = defineRouting({
    locales,
    defaultLocale: resolveDefaultLocale(),
    localePrefix: "as-needed",
    localeDetection: false,
});
