import { directionFor, type Locale } from "@calibra/shared/i18n";
import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";

import { composerMessages } from "#/lib/i18n/composer-messages";
import { routing } from "#/lib/i18n/routing";
import { themeFontVariables } from "#/lib/theme-fonts";

import "../../composer/editor/editor.css";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

/**
 * The Composer editor's own root (`/__editor/*`, outside the shop templates and outside the proxy).
 * Persian by default; the editor's copy is loaded here explicitly (next-intl's locale routing does
 * not run for this tree), with the bazaar's `common` area its primitives use.
 */
export default async function EditorLayout({ children }: { children: ReactNode }) {
    const locale = routing.defaultLocale as Locale;
    const [composer, common] = await Promise.all([
        composerMessages(locale),
        import(`../../../messages/bazaar/${locale}/common.json`).then((module) => module.default as Record<string, unknown>),
    ]);
    /** The bazaar primitives the editor builds with read `bazaar.common` (close, …). */
    const messages = { composer, bazaar: { common } };
    return (
        <html lang={locale} dir={directionFor(locale)} className={themeFontVariables} suppressHydrationWarning>
            <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
                <NextIntlClientProvider locale={locale} messages={messages}>
                    {children}
                </NextIntlClientProvider>
            </body>
        </html>
    );
}
