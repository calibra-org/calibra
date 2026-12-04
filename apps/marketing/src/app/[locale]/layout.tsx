import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { type MarketingLocale, routing } from "#/lib/i18n/routing";
import { siteUrl } from "#/lib/site";
import "#/styles/globals.css";

/** Placeholder metadata; P6 replaces it with `generateMetadata` (title, description, OG, canonical). */
export const metadata: Metadata = {
    metadataBase: siteUrl,
    title: "رایتی",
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
 */
export default async function LocaleLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    if (!hasLocale(routing.locales, locale)) notFound();
    setRequestLocale(locale);

    return (
        <html lang="fa" dir="rtl">
            <body>{children}</body>
        </html>
    );
}
