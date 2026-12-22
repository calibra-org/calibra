import { DirectionProvider } from "@raayti/panel-kit/direction-provider";
import { type MessageTree, pickMessages } from "@raayti/shared";
import { directionFor, type Locale, locales } from "@raayti/shared/i18n";
/// <reference types="next/image-types/global" />
import { titleTemplate } from "@raayti/shared/tab";
import type { Metadata } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Inter, Vazirmatn } from "next/font/google";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import appleIcon from "#/brand/apple-icon.png";
import icon from "#/brand/icon.svg";
import { TooltipProvider } from "#/components/ui/tooltip";
import { CONSOLE_ROOT_MESSAGES } from "#/lib/i18n/client-namespaces";
import { routing } from "#/lib/i18n/routing";
import { getResolvedTheme } from "#/lib/theme";
import { cn } from "#/lib/utils";
import "#/styles/globals.css";

/**
 * Not preloaded: Persian, the default, sets Vazirmatn first (its Latin subset covers Latin text
 * too), so Inter is only a fallback there, and a preload would spend the first round trips on a
 * font the page may never draw. English, where Inter leads, swaps it in once it arrives.
 */
const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
    display: "swap",
    preload: false,
});

const vazirmatn = Vazirmatn({
    subsets: ["arabic", "latin"],
    variable: "--font-vazirmatn",
    display: "swap",
});

/** The tab: the brand's icon, and the page's title, then «کنسول» so it is never mistaken for a shop's dashboard. */
export async function generateMetadata({ params }: Pick<LayoutProps, "params">): Promise<Metadata> {
    const { locale } = await params;
    const known = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
    const site = await getTranslations({ locale: known, namespace: "Site" });
    const t = await getTranslations({ locale: known, namespace: "Tab" });
    return {
        title: { default: site("name"), template: titleTemplate(t("owner"), known) },
        description: site("tagline"),
        icons: { icon: { url: icon.src, type: "image/svg+xml" }, apple: appleIcon.src },
        robots: { index: false, follow: false },
    };
}

export function generateStaticParams(): { locale: Locale }[] {
    return locales.map((locale) => ({ locale }));
}

/** Every console route reads the operator session cookie, so render dynamically per request. */
export const dynamic = "force-dynamic";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

export default async function LocaleLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    if (!hasLocale(routing.locales, locale)) notFound();
    setRequestLocale(locale);

    const theme = await getResolvedTheme();
    /**
     * Only the namespaces every page's client components share; the shell and each page add their
     * own (`ClientMessages`). Without `messages` the provider would inline the whole catalog into
     * every HTML document.
     */
    const messages = pickMessages((await getMessages()) as MessageTree, CONSOLE_ROOT_MESSAGES);

    return (
        <html
            lang={locale}
            dir={directionFor(locale)}
            className={cn(inter.variable, vazirmatn.variable, theme === "dark" && "dark")}
            style={{ colorScheme: theme }}
            suppressHydrationWarning
        >
            <body className="min-h-dvh bg-background text-foreground antialiased">
                <NextIntlClientProvider messages={messages}>
                    <DirectionProvider direction={directionFor(locale)}>
                        <TooltipProvider>{children}</TooltipProvider>
                    </DirectionProvider>
                </NextIntlClientProvider>
            </body>
        </html>
    );
}
