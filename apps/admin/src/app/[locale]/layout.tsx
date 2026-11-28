import { DirectionProvider } from "@calibra/panel-kit/direction-provider";
import { directionFor, type Locale, locales } from "@calibra/shared/i18n";
import type { Metadata } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Inter, Vazirmatn } from "next/font/google";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { TooltipProvider } from "#/components/ui/tooltip";
import { routing } from "#/lib/i18n/routing";
import { getThemePreference } from "#/lib/theme";
import { htmlThemeAttributes } from "#/lib/theme-preference";
import { cn } from "#/lib/utils";
import "#/styles/globals.css";

const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
    display: "swap",
});

const vazirmatn = Vazirmatn({
    subsets: ["arabic", "latin"],
    variable: "--font-vazirmatn",
    display: "swap",
});

export const metadata: Metadata = {
    title: { default: "Admin", template: "%s · Admin" },
    description: "Commerce admin panel.",
    robots: { index: false, follow: false },
};

export function generateStaticParams(): { locale: Locale }[] {
    return locales.map((locale) => ({ locale }));
}

/**
 * Every admin route depends on the request `Host` (the proxy rewrites a shop-less host to the
 * platform "unknown shop" page, and `apiServer()` / session checks scope by the resolved tenant).
 * Next's full-route cache keys flights by pathname **without** the Host, so a statically-cached
 * `/dashboard` flight produced on a platform host (→ unknown shop) would bleed onto a real shop host
 * on the next soft-navigation — the "unknown shop flashes after login, fixed on refresh" bug. Force
 * dynamic rendering so each request re-resolves its own host; a per-tenant operator panel has no use
 * for cross-host static caching anyway.
 */
export const dynamic = "force-dynamic";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

export default async function LocaleLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    if (!hasLocale(routing.locales, locale)) notFound();
    setRequestLocale(locale);

    const theme = htmlThemeAttributes(await getThemePreference());

    return (
        <html
            lang={locale}
            dir={directionFor(locale)}
            className={cn(inter.variable, vazirmatn.variable, theme.dark && "dark")}
            data-theme={theme.dataTheme}
            style={{ colorScheme: theme.colorScheme }}
            suppressHydrationWarning
        >
            <body className="min-h-dvh bg-background text-foreground antialiased">
                <NextIntlClientProvider>
                    <DirectionProvider direction={directionFor(locale)}>
                        <TooltipProvider>{children}</TooltipProvider>
                    </DirectionProvider>
                </NextIntlClientProvider>
            </body>
        </html>
    );
}
