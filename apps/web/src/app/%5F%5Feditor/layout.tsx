import { directionFor, type Locale } from "@raayti/shared/i18n";
import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { raaytiIcons } from "#/brand/icons";
import { EDITOR_UI_LOCALE_COOKIE, editorUiLocale } from "#/composer/runtime/editor-cookie";
import { bazaarArea } from "#/lib/i18n/catalogs";
import { composerMessages } from "#/lib/i18n/composer-messages";
import { themeFontVariables } from "#/lib/theme-fonts";

import "../../composer/editor/editor.css";

/** The editor is per session and reads its cookies outside `<Suspense>`: never instant, never cached. */
export const instant = false;

export const metadata: Metadata = { icons: raaytiIcons, robots: { index: false, follow: false }, referrer: "no-referrer" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

/**
 * The Composer editor's own root (`/__editor/*`, outside the shop templates and outside the proxy).
 * The interface speaks the admin's language (`raayti_editor_ui`, set by `/__editor/start` from the
 * admin's locale; Persian by default); the editor's copy is loaded here explicitly (next-intl's
 * locale routing does not run for this tree), with the bazaar's `common` area its primitives use.
 */
export default async function EditorLayout({ children }: { children: ReactNode }) {
    const locale: Locale = editorUiLocale((await cookies()).get(EDITOR_UI_LOCALE_COOKIE)?.value);
    /** The bazaar primitives the editor builds with read `bazaar.common` (close, …). */
    const messages = { composer: composerMessages(locale), bazaar: { common: bazaarArea(locale, "common") } };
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
