import type { ThemeSettings } from "@calibra/composer";
import { directionFor, type Locale } from "@calibra/shared/i18n";
import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { FrameAgentMount } from "#/composer/editor/mounts/frame-agent-mount";
import { editorContext } from "#/composer/runtime/resolve-design";
import { AudienceBeacon } from "#/lib/audience/beacon";
import { toShopSession } from "#/lib/client/session";
import { getCart, getDraftDesign, getEditorSession, getFavoriteIds, getMe, getMoneyConfig } from "#/lib/data";
import { BAZAAR_CLIENT_MESSAGES } from "#/lib/i18n/client-namespaces";
import { type MessageTree, pickMessages } from "#/lib/i18n/pick-messages";
import { routing } from "#/lib/i18n/routing";
import { requireTenant } from "#/lib/tenant/current-tenant";
import { themeFontVariables } from "#/lib/theme-fonts";
import { EditingBar } from "#/templates/bazaar/composer/editing-bar";
import { bazaarThemeFromSettings, bazaarThemeStylesheet } from "#/templates/bazaar/lib/tokens";
import { BazaarProviders } from "#/templates/bazaar/providers";

import "../../../templates/bazaar/styles.css";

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
        icons: brand.faviconUrl ? { icon: brand.faviconUrl } : undefined,
        openGraph: { siteName: brand.name, type: "website" },
    };
}

type Branding = Awaited<ReturnType<typeof requireTenant>>["branding"] | undefined;

/**
 * The theme stylesheet of this render: the shop's PUBLISHED theme (the `branding` a Composer publish
 * projects: accent, neutrals, corners, font pairing), or, in the Composer's canvas frame, the DRAFT
 * theme (the theme panel's edits; the shell also swaps it live before the autosave lands).
 */
function themeCss(branding: Branding, draft: ThemeSettings | null): string {
    if (draft) return bazaarThemeFromSettings(draft);
    return bazaarThemeStylesheet(branding?.palette, {
        neutral: branding?.neutral,
        corners: branding?.corners,
        fonts: branding?.font,
    });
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

    const [tenant, money, cart, me, favorites, t, messages] = await Promise.all([
        requireTenant(),
        getMoneyConfig(),
        getCart(),
        getMe(),
        getFavoriteIds(),
        getTranslations("bazaar.common"),
        getMessages(),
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
            className={themeFontVariables}
            suppressHydrationWarning
        >
            <head>
                {/* oxlint-disable-next-line react/no-danger -- server-generated stylesheet from the validated tenant palette; the accent is pattern-checked in readAccent(), every other value comes from a lookup table */}
                <style
                    id="shop-theme"
                    dangerouslySetInnerHTML={{ __html: themeCss(tenant.branding, draft?.document.theme ?? null) }}
                />
            </head>
            <body className="min-h-dvh bg-surface font-sans text-foreground antialiased">
                {/*
                 * Only what every page's client parts read; each route segment adds its own namespaces
                 * (`ClientMessages` in the segment layouts). The Composer's copy is in the catalog only
                 * in the editor's canvas frame, and then it ships too.
                 */}
                <NextIntlClientProvider
                    messages={pickMessages(messages as MessageTree, [...BAZAAR_CLIENT_MESSAGES.root, "composer"])}
                >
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
