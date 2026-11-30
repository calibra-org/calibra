import type { ThemeSettings } from "@calibra/composer";
import { directionFor, type Locale } from "@calibra/shared/i18n";
import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { FrameAgentMount } from "#/composer/editor/mounts/frame-agent-mount";
import { editorContext } from "#/composer/runtime/resolve-design";
import { AudienceBeacon } from "#/lib/audience/beacon";
import { toShopSession } from "#/lib/client/session";
import { getCart, getDraftDesign, getEditorSession, getFavoriteIds, getMe, getMoneyConfig } from "#/lib/data";
import { fontVariables } from "#/lib/fonts";
import { routing } from "#/lib/i18n/routing";
import { requireTenant } from "#/lib/tenant/current-tenant";
import { EditingBar } from "#/templates/bazaar/composer/editing-bar";
import { bazaarThemeStylesheet } from "#/templates/bazaar/lib/tokens";
import { BazaarProviders } from "#/templates/bazaar/providers";

import "../../../templates/bazaar/styles.css";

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

/**
 * The theme stylesheet of this render: the shop's published branding, or, in the Composer's canvas
 * frame, the DRAFT theme (the theme panel's live edits). The single call site of the bazaar theme for
 * the theme builder to extend (corners, neutrals, fonts).
 */
function themeCss(palette: Parameters<typeof bazaarThemeStylesheet>[0], draft: ThemeSettings | null): string {
    return bazaarThemeStylesheet(draft && palette ? { ...palette, accent: draft.brand_color } : palette);
}

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor: "#ffffff",
};

/**
 * The bazaar template's root layout (its own `<html>`: the proxy rewrites a bazaar shop's requests
 * into `app/bazaar/[locale]`, so this never shares a document with the default template). It injects
 * the shop theme before first paint (light only), wires the client providers with the server's
 * cart / favourites / session as the query cache seed, and leaves the chrome to the route groups:
 * `(shop)` renders the full header/footer/bottom nav, `(focus)` the minimal checkout/login header.
 */
export default async function BazaarLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    if (!hasLocale(routing.locales, locale)) notFound();
    setRequestLocale(locale);

    const [tenant, money, cart, me, favorites, t] = await Promise.all([
        requireTenant(),
        getMoneyConfig(),
        getCart(),
        getMe(),
        getFavoriteIds(),
        getTranslations("bazaar.common"),
    ]);
    const direction = directionFor(locale as Locale);
    /** Edit mode: the API accepted the editor session for this canvas-frame render. Shoppers skip it (no header). */
    const edit = await editorContext("bazaar");
    const draft = edit ? await getDraftDesign() : null;
    /** Outside the canvas, a browser holding a live editor session gets the "you are editing" bar (no cookie: no call). */
    const editing = edit ? null : await getEditorSession();

    return (
        <html
            lang={locale}
            dir={direction}
            data-template="bazaar"
            data-scroll-behavior="smooth"
            className={fontVariables}
            suppressHydrationWarning
        >
            <head>
                {/* oxlint-disable-next-line react/no-danger -- server-generated stylesheet from the validated tenant palette; values are pattern-checked in readAccent() */}
                <style
                    id="shop-theme"
                    dangerouslySetInnerHTML={{ __html: themeCss(tenant.branding?.palette, draft?.document.theme ?? null) }}
                />
            </head>
            <body className="min-h-dvh bg-surface font-sans text-foreground antialiased">
                <NextIntlClientProvider>
                    <BazaarProviders
                        direction={direction}
                        money={money}
                        seed={{ cart, favorites: me ? (favorites ?? []) : null, session: toShopSession(me) }}
                    >
                        <a
                            href="#main"
                            className="sr-only z-toast rounded-control bg-accent px-4 py-2 text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
                        >
                            {t("skipToContent")}
                        </a>
                        {editing ? <EditingBar locale={locale} shopName={editing.shop_name} /> : null}
                        {children}
                    </BazaarProviders>
                </NextIntlClientProvider>
                {edit ? <FrameAgentMount page="" locale={locale} /> : <AudienceBeacon />}
            </body>
        </html>
    );
}
