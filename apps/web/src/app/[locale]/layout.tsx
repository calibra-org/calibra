import { directionFor, type Locale } from "@calibra/shared/i18n";
import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { Footer } from "#/components/layout/footer";
import { Header } from "#/components/layout/header";
import { LocaleAlternateProvider } from "#/components/layout/locale-alternate";
import { MobileNav } from "#/components/layout/mobile-nav";
import type { ThemeChoice } from "#/components/layout/preferences";
import { MoneyProvider } from "#/components/money";
import { ToastProvider } from "#/components/ui/toast";
import { cartItemCount } from "#/lib/cart";
import { getCart, getMe, getMoneyConfig } from "#/lib/data";
import { fontVariables } from "#/lib/fonts";
import { routing } from "#/lib/i18n/routing";
import { THEME_COOKIE } from "#/lib/session";
import { themeStylesheet } from "#/lib/tenant/branding";
import { requireTenant } from "#/lib/tenant/current-tenant";

import "../../styles/globals.css";

export async function generateMetadata(): Promise<Metadata> {
    const tenant = await requireTenant();
    const brand = tenant.branding;
    return {
        title: { default: brand.tagline ? `${brand.name} | ${brand.tagline}` : brand.name, template: `%s | ${brand.name}` },
        description: brand.tagline || brand.name,
        applicationName: brand.name,
        icons: brand.faviconUrl ? { icon: brand.faviconUrl } : undefined,
        openGraph: { siteName: brand.name, type: "website" },
    };
}

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
};

function readTheme(value: string | undefined): ThemeChoice {
    return value === "light" || value === "dark" ? value : "system";
}

/**
 * Shop shell. The tenant (validated by the proxy) themes the page: its palette is injected as a
 * stylesheet in `<head>` before first paint (light + derived dark), its name/logo fill the header.
 * Locale drives `lang` / `dir`, so every logical utility flips for Persian RTL.
 */
export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    if (!hasLocale(routing.locales, locale)) notFound();
    setRequestLocale(locale);

    const [tenant, money, cart, me, store, t] = await Promise.all([
        requireTenant(),
        getMoneyConfig(),
        getCart(),
        getMe(),
        cookies(),
        getTranslations("common"),
    ]);
    const theme = readTheme(store.get(THEME_COOKIE)?.value);

    return (
        <html
            lang={locale}
            dir={directionFor(locale as Locale)}
            data-theme={theme}
            data-scroll-behavior="smooth"
            className={fontVariables}
            suppressHydrationWarning
        >
            <head>
                {/* oxlint-disable-next-line react/no-danger -- server-generated stylesheet from the validated tenant palette; values are pattern-checked in themeStylesheet() */}
                <style id="shop-theme" dangerouslySetInnerHTML={{ __html: themeStylesheet(tenant.branding?.palette) }} />
            </head>
            <body className="min-h-dvh font-sans antialiased">
                <NextIntlClientProvider>
                    <MoneyProvider config={money}>
                        <ToastProvider>
                            <LocaleAlternateProvider>
                                <a
                                    href="#main"
                                    className="sr-only z-50 rounded-lg bg-accent px-4 py-2 text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
                                >
                                    {t("skipToContent")}
                                </a>
                                <Header tenant={tenant} theme={theme} />
                                <main id="main" className="mx-auto min-h-[60dvh] max-w-7xl px-4 pt-5 pb-8 sm:pt-8">
                                    {children}
                                </main>
                                <Footer tenant={tenant} />
                                <MobileNav cartCount={cartItemCount(cart)} signedIn={me !== null} />
                            </LocaleAlternateProvider>
                        </ToastProvider>
                    </MoneyProvider>
                </NextIntlClientProvider>
            </body>
        </html>
    );
}
