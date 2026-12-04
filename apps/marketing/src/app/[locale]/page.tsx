import { getTranslations, setRequestLocale } from "next-intl/server";

import type { MarketingLocale } from "#/lib/i18n/routing";

/**
 * The landing is prerendered whole at build time: any request-time read (cookies, headers,
 * `searchParams`, an uncached fetch) fails the build instead of quietly making `/` dynamic.
 */
export const ensureStatic = "navigation";

interface PageProps {
    params: Promise<{ locale: MarketingLocale }>;
}

/** P0 placeholder; the sections land from P1 on. */
export default async function HomePage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("home");

    return (
        <main id="main">
            <p>{t("placeholder")}</p>
        </main>
    );
}
