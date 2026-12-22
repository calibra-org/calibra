import { directionFor, type Locale } from "@raayti/shared/i18n";
import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { Footer } from "#/components/layout/footer";
import { Header } from "#/components/layout/header";
import { LocaleAlternateProvider } from "#/components/layout/locale-alternate";
import { MobileNav } from "#/components/layout/mobile-nav";
import { MoneyProvider } from "#/components/money";
import { ToastProvider } from "#/components/ui/toast";
import { FavoritesProvider } from "#/components/wishlist/favorites-provider";
import { AudienceBeacon } from "#/lib/audience/beacon";
import { cartItemCount } from "#/lib/cart";
import { getCart, getFavoriteIds, getMe, getMoneyConfig } from "#/lib/data";
import { fontVariables } from "#/lib/fonts";
import { routing } from "#/lib/i18n/routing";
import { themeStylesheet } from "#/lib/tenant/branding";
import { requireTenant } from "#/lib/tenant/current-tenant";
import { shopIconPath } from "#/lib/tenant/shop-icon";

import "../../styles/globals.css";

/**
 * Cache Components foundation (docs/performance.md §8.2): this tree still reads cookies and headers
 * outside `<Suspense>`, so every segment below may block. The cached-shell phase removes it.
 */
export const instant = false;

/** A root param needs at least one build-time value under Cache Components; other values render on demand. */
export function generateStaticParams(): { locale: string }[] {
    return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
    const tenant = await requireTenant();
    const brand = tenant.branding;
    return {
        title: { default: brand.tagline ? `${brand.name} | ${brand.tagline}` : brand.name, template: `%s | ${brand.name}` },
        description: brand.tagline || brand.name,
        applicationName: brand.name,
        icons: { icon: brand.faviconUrl ?? shopIconPath(brand.name, brand.palette.accent) },
        openGraph: { siteName: brand.name, type: "website" },
    };
}

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
};

/**
 * Shop shell. The tenant (validated by the proxy) themes the page: its palette is injected as a
 * stylesheet in `<head>` before first paint (light only — shops have no dark mode), its name/logo fill the header.
 * Locale drives `lang` / `dir`, so every logical utility flips for Persian RTL.
 */
export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    if (!hasLocale(routing.locales, locale)) notFound();
    setRequestLocale(locale);

    const [tenant, money, cart, me, favorites, t, messages] = await Promise.all([
        requireTenant(),
        getMoneyConfig(),
        getCart(),
        getMe(),
        getFavoriteIds(),
        getTranslations("common"),
        getMessages(),
    ]);
    /** The bazaar template's and the Composer's copy are never used here: keep them out of every page's payload. */
    const { bazaar: _bazaar, composer: _composer, ...clientMessages } = messages as Record<string, unknown>;

    return (
        <html
            lang={locale}
            dir={directionFor(locale as Locale)}
            data-scroll-behavior="smooth"
            className={fontVariables}
            suppressHydrationWarning
        >
            <head>
                {/* oxlint-disable-next-line react/no-danger -- server-generated stylesheet from the validated tenant palette; values are pattern-checked in themeStylesheet() */}
                <style id="shop-theme" dangerouslySetInnerHTML={{ __html: themeStylesheet(tenant.branding?.palette) }} />
            </head>
            <body className="min-h-dvh font-sans antialiased">
                <NextIntlClientProvider messages={clientMessages as typeof messages}>
                    <MoneyProvider config={money}>
                        <ToastProvider>
                            <FavoritesProvider initial={me ? (favorites ?? []) : null}>
                                <LocaleAlternateProvider>
                                    <a
                                        href="#main"
                                        className="sr-only z-50 rounded-lg bg-accent px-4 py-2 text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
                                    >
                                        {t("skipToContent")}
                                    </a>
                                    <Header tenant={tenant} />
                                    <main id="main" className="mx-auto min-h-[60dvh] max-w-7xl px-4 pt-5 pb-8 sm:pt-8">
                                        {children}
                                    </main>
                                    <Footer tenant={tenant} />
                                    <MobileNav cartCount={cartItemCount(cart)} signedIn={me !== null} />
                                </LocaleAlternateProvider>
                            </FavoritesProvider>
                        </ToastProvider>
                    </MoneyProvider>
                </NextIntlClientProvider>
                <AudienceBeacon />
            </body>
        </html>
    );
}
