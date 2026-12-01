import type { Locale } from "@calibra/shared/i18n";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";

import { BAZAAR_MESSAGE_AREAS } from "./bazaar-areas";
import { composerMessages } from "./composer-messages";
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

/**
 * Resolve the active locale per request and lazy-load its catalog (wired in `next.config.ts`). It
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
    const [base, bazaar, composer] = await Promise.all([
        import(`../../../messages/${locale}.json`).then((m) => m.default as Catalog),
        bazaarMessages(locale),
        composerMessages(locale),
    ]);
    return { locale, messages: { ...base, bazaar, composer } };
});
