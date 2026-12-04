import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";

import fa from "../../../messages/fa.json";

import { type MarketingLocale, routing } from "./routing";

/** Every locale's catalog, imported statically: an `import()` mid-render would stall the static shell. */
const catalogs = { fa } satisfies Record<MarketingLocale, unknown>;

/**
 * Locale + message-catalog loader, wired into Next.js by `createNextIntlPlugin` in `next.config.ts`.
 * It reads no request API (the locale comes from the route via `setRequestLocale`), so `/` stays a
 * static prerender. Messages are read on the server only: there is no `NextIntlClientProvider`
 * (README decision C23), so client islands receive their strings as props.
 */
export default getRequestConfig(async ({ requestLocale }) => {
    const requested = await requestLocale;
    const locale: MarketingLocale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;

    return { locale, messages: catalogs[locale] };
});
