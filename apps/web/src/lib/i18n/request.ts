import type { Locale } from "@raayti/shared/i18n";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";

import { BAZAAR_MESSAGE_AREAS } from "./bazaar-areas";
import { bazaarArea, baseMessages, type Catalog } from "./catalogs";
import { composerMessages } from "./composer-messages";
import { routing } from "./routing";

/**
 * The bazaar template's copy, one file per area (`messages/bazaar/<locale>/<area>.json`) so parallel
 * page builders never edit the same JSON file. Nested under `bazaar.<area>` in the catalog:
 * `useTranslations("bazaar.cart")`.
 */
function bazaarMessages(locale: Locale): Catalog {
    return Object.fromEntries(BAZAAR_MESSAGE_AREAS.map((area) => [area, bazaarArea(locale, area)]));
}

/**
 * Resolve the active locale per request and assemble its catalog (wired in `next.config.ts`) from the
 * statically imported message files (`catalogs.ts`: never an `import()` inside a render). It
 * reads no request API (the locale comes from the route via `setRequestLocale`), so a cached page
 * shell can translate. The Composer's copy is part of the SERVER catalog for every render (server
 * renderers of the canvas read it); what reaches the browser is picked per tree: the bazaar layout
 * ships `composer.*` only in the editor's canvas frame, and the default template never does.
 */
/**
 * The `[locale]` root param of the route being rendered. Unlike next-intl's own fallback (a request
 * header), it is not a request API, so components that render without `setRequestLocale` having run
 * first (a segment's `loading.tsx`) still belong to the cached shell. `undefined` outside a
 * `[locale]` tree and where root params are unavailable (route handlers, server actions).
 */
async function routeLocale(): Promise<string | undefined> {
    try {
        const value = (await rootLocale()) as unknown;
        return typeof value === "string" ? value : undefined;
    } catch {
        return undefined;
    }
}

export default getRequestConfig(async ({ requestLocale }) => {
    const requested = (await routeLocale()) ?? (await requestLocale);
    const locale: Locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
    return {
        locale,
        messages: { ...baseMessages(locale), bazaar: bazaarMessages(locale), composer: composerMessages(locale) },
    };
});
