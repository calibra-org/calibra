import type { Locale } from "@calibra/shared/i18n";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";

import { BAZAAR_MESSAGE_AREAS } from "./bazaar-areas";
import { routing } from "./routing";

type Catalog = Record<string, unknown>;

/**
 * The bazaar template's copy, one file per area (`messages/bazaar/<locale>/<area>.json`) so parallel
 * page builders never edit the same JSON file. Nested under `bazaar.<area>` in the catalog:
 * `useTranslations("bazaar.cart")`.
 */
async function bazaarMessages(locale: Locale): Promise<Catalog> {
    const entries = await Promise.all(
        BAZAAR_MESSAGE_AREAS.map(
            async (area) => [area, (await import(`../../../messages/bazaar/${locale}/${area}.json`)).default as Catalog] as const,
        ),
    );
    return Object.fromEntries(entries);
}

/** Resolve the active locale per request and lazy-load its catalog (wired in `next.config.ts`). */
export default getRequestConfig(async ({ requestLocale }) => {
    const requested = await requestLocale;
    const locale: Locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
    const [base, bazaar] = await Promise.all([
        import(`../../../messages/${locale}.json`).then((m) => m.default as Catalog),
        bazaarMessages(locale),
    ]);
    return { locale, messages: { ...base, bazaar } };
});
