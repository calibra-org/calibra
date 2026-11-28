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
import { getResolvedTheme } from "#/lib/theme";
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
    title: { default: "Console", template: "%s · Console" },
    description: "Calibra control plane.",
    robots: { index: false, follow: false },
};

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

    return (
        <html
            lang={locale}
            dir={directionFor(locale)}
            className={cn(inter.variable, vazirmatn.variable, theme === "dark" && "dark")}
            style={{ colorScheme: theme }}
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
