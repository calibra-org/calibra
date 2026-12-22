import { shopPathPrefix } from "@raayti/composer/locales";
import type { Locale } from "@raayti/shared/i18n";

/**
 * The address a shopper opens: the storefront origin, the language prefix when the shop serves that language, and an
 * already-encoded storefront `path` (`pageSlugPath`, `postSlugPath`, …). `null` without a usable
 * http(s) origin, so a link is never built against a guessed host.
 */
export function storefrontUrl(origin: string | null | undefined, path: string, locale: Locale): string | null {
    if (!origin) return null;
    try {
        const url = new URL(origin);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        return `${url.origin}${shopPathPrefix(locale)}${path}`;
    } catch {
        return null;
    }
}
