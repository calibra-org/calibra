import type { Metadata, Viewport } from "next";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { Footer } from "#/components/footer/footer";
import { Header } from "#/components/header/header";
import { SkipLink } from "#/components/layout/skip-link";
import { LeadDialog } from "#/components/lead/lead-dialog";
import { leadStrings } from "#/components/lead/lead-strings";
import { fontVariables } from "#/lib/fonts";
import { type MarketingLocale, routing } from "#/lib/i18n/routing";
import { siteMetadata } from "#/lib/metadata";
import { indexable, siteUrl } from "#/lib/site";
import "#/styles/globals.css";

/**
 * The metadata every page inherits (PLAN P6.1, `#/lib/metadata`): title, description, the `fa_IR`
 * share card, and `index` on the production build only. Pages add their own canonical and title.
 */
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations({ locale: routing.defaultLocale, namespace: "meta" });
    const brand = await getTranslations({ locale: routing.defaultLocale, namespace: "brand" });
    return siteMetadata(
        { title: t("title"), description: t("description"), ogAlt: t("ogAlt"), siteName: brand("name") },
        { base: siteUrl, indexable },
    );
}

/**
 * Light only (C29): `only light` opts the page out of Chromium's auto-dark, and the browser chrome
 * takes the canvas colour (`--gray-1`, #FAFAFB).
 */
export const viewport: Viewport = {
    colorScheme: "only light",
    themeColor: "#FAFAFB",
};

export function generateStaticParams(): { locale: MarketingLocale }[] {
    return routing.locales.map((locale) => ({ locale }));
}

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * The document for raayti.com: Persian, right-to-left, light only. It reads no cookie and no header
 * and mounts no `NextIntlClientProvider` (README decision C23), so it never makes a page dynamic and
 * ships no message catalog to the browser.
 *
 * Landmarks, in order: the skip link «رفتن به محتوای اصلی», `header` (with `nav[aria-label="اصلی"]`),
 * the page's own `main#main`, `footer`. Every page renders its `<main id="main">`.
 *
 * After the footer, the closed lead dialog (`lead-dialog.tsx`): every page's «شروع رایگان» opens it
 * once the island hydrates, and links to the home page's inline form until then. With
 * `NEXT_PUBLIC_SIGNUP_OPEN=true` the CTAs go to `/signup` and no dialog is mounted. The flag is read
 * straight from `process.env` here, not through `#/lib/site`, so the build folds the branch and the
 * dialog's island leaves every page's first-load JavaScript (PLAN P9 ACCEPTANCE).
 */
export default async function LocaleLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    if (!hasLocale(routing.locales, locale)) notFound();
    setRequestLocale(locale);
    const lead = await getTranslations("lead");

    return (
        <html lang="fa" dir="rtl" className={fontVariables}>
            <body>
                <SkipLink />
                <Header />
                {children}
                <Footer />
                {process.env.NEXT_PUBLIC_SIGNUP_OPEN === "true" ? null : (
                    <LeadDialog
                        strings={await leadStrings()}
                        title={lead("title")}
                        intro={lead("intro")}
                        closeLabel={lead("close")}
                    />
                )}
            </body>
        </html>
    );
}
