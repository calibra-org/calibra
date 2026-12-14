import type { Locale } from "@raayti/shared/i18n";

/**
 * The address a shopper opens: the storefront origin, the English prefix when asked, and an
 * already-encoded storefront `path` (`pageSlugPath`, `postSlugPath`, …). `null` without a usable
 * http(s) origin, so a link is never built against a guessed host.
 */
export function storefrontUrl(origin: string | null | undefined, path: string, locale: Locale): string | null {
    if (!origin) return null;
    try {
        const url = new URL(origin);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        return `${url.origin}${locale === "en" ? "/en" : ""}${path}`;
    } catch {
        return null;
    }
}
