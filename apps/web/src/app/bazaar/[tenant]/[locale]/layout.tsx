import type { ThemeSettings } from "@raayti/composer";
import { directionFor, type Locale } from "@raayti/shared/i18n";
import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";

import { FrameAgentMount } from "#/composer/editor/mounts/frame-agent-mount";
import { editorContext } from "#/composer/runtime/resolve-design";
import { AudienceBeacon } from "#/lib/audience/beacon";
import { CurrentQuerySync } from "#/lib/client/current-query";
import { getDraftDesign, getEditorSession, getMoneyConfig, getShopProfile } from "#/lib/data";
import { SHELL_TENANT } from "#/lib/data/public/client";
import { isTenantSlug } from "#/lib/data/public/tags";
import { BAZAAR_CLIENT_MESSAGES } from "#/lib/i18n/client-namespaces";
import { type MessageTree, pickMessages } from "#/lib/i18n/pick-messages";
import { routing } from "#/lib/i18n/routing";
import { noFlashScript } from "#/lib/recs/device";
import type { StorefrontTenant } from "#/lib/tenant/current-tenant";
import { shopIconPath } from "#/lib/tenant/shop-icon";
import { themeFontVariables } from "#/lib/theme-fonts";
import { EditingBar } from "#/templates/bazaar/composer/editing-bar";
import { bazaarThemeFromSettings, bazaarThemeStylesheet } from "#/templates/bazaar/lib/tokens";
import { BazaarProviders } from "#/templates/bazaar/providers";
import { SessionSeedHole } from "#/templates/bazaar/session-seed";
import { shopperHintScript } from "#/templates/bazaar/shell/shopper-hint";

import "../../../../templates/bazaar/styles.css";

/**
 * The bazaar tree is cached per shop and locale (docs/performance.md §8): the proxy rewrites a shop's
 * request to `/bazaar/{slug}/{locale}/…`, so the shop is a route param, every public read is keyed by
 * it, and each URL's prerendered shell is stored once and served to every shopper. Build time needs
 * one value per root param; the placeholder shop answers with empty fixtures, never the API. Every
 * real shop's shell renders on its first request and is then reused until a tag bust or the TTL.
 */
export function generateStaticParams(): { tenant: string; locale: string }[] {
    return routing.locales.map((locale) => ({ tenant: SHELL_TENANT.slug, locale }));
}

export async function generateMetadata(): Promise<Metadata> {
    const tenant = await getShopProfile();
    const brand = tenant.branding;
    return {
        title: { default: brand.tagline ? `${brand.name} | ${brand.tagline}` : brand.name, template: `%s | ${brand.name}` },
        description: brand.tagline || brand.name,
        applicationName: brand.name,
        icons: { icon: brand.faviconUrl ?? shopIconPath(brand.name, brand.palette.accent) },
        openGraph: { siteName: brand.name, type: "website" },
    };
}

type Branding = StorefrontTenant["branding"] | undefined;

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
 * Editor-only state of this render. Shoppers are never in Draft Mode (the proxy drops its cookie
 * without an editor cookie), so for them this reads no request API and the layout stays part of the
 * cached shell. In the editor's browser every cached function re-runs and stores nothing.
 */
async function editorState(): Promise<{
    edit: Awaited<ReturnType<typeof editorContext>>;
    draftTheme: ThemeSettings | null;
    editing: { shopName: string } | null;
}> {
    if (!(await draftMode()).isEnabled) return { edit: null, draftTheme: null, editing: null };
    const edit = await editorContext("bazaar");
    const draft = edit ? await getDraftDesign() : null;
    /** Outside the canvas, a browser holding a live editor session gets the "you are editing" bar. */
    const session = edit ? null : await getEditorSession();
    return {
        edit,
        draftTheme: draft?.document.theme ?? null,
        editing: session ? { shopName: session.shop_name } : null,
    };
}

/**
 * The bazaar template's root layout (its own `<html>`). It injects the shop theme before first paint
 * (light only) and wires the client providers; the route groups add the chrome: `(shop)` the full
 * header/footer/bottom nav, `(focus)` the minimal checkout/login header.
 *
 * Everything here is public and cached with the page shell. The shopper's own state (cart,
 * favourites, session) is the `SessionSeedHole`: a `<Suspense>` hole that streams in after the
 * shell and seeds the query cache every badge, heart and account menu reads.
 */
export default async function BazaarLayout({
    children,
    params,
}: {
    children: ReactNode;
    params: Promise<{ tenant: string; locale: string }>;
}) {
    const { tenant: slug, locale } = await params;
    if (!hasLocale(routing.locales, locale) || !isTenantSlug(slug)) notFound();
    setRequestLocale(locale);

    const [tenant, money, t, messages, editor] = await Promise.all([
        getShopProfile(),
        getMoneyConfig(),
        getTranslations("bazaar.common"),
        getMessages(),
        editorState(),
    ]);
    const direction = directionFor(locale as Locale);
    const shipped: readonly string[] = BAZAAR_CLIENT_MESSAGES.root;
    const clientNamespaces = editor.edit ? [...shipped, ...BAZAAR_CLIENT_MESSAGES.editorFrame] : shipped;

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
                <style id="shop-theme" dangerouslySetInnerHTML={{ __html: themeCss(tenant.branding, editor.draftTheme) }} />
                {editor.edit ? null : (
                    /* oxlint-disable-next-line react/no-danger -- a fixed, server-built script (no input): marks a returning shopper's browser before first paint so the cached shell reserves the right space for the parts that stream in (`shopper-hint.ts`) */
                    <script dangerouslySetInnerHTML={{ __html: shopperHintScript() }} />
                )}
                {editor.edit || tenant.recs_active !== true ? null : (
                    /* oxlint-disable-next-line react/no-danger -- a fixed, server-built script (no input): marks a browser with viewed products before first paint so personal slots reserve a skeleton instead of flashing (docs/recommendations-reference.md) */
                    <script dangerouslySetInnerHTML={{ __html: noFlashScript() }} />
                )}
            </head>
            <body className="min-h-dvh bg-surface font-sans text-foreground antialiased">
                {/*
                 * Only what every page's client parts read; each route segment adds its own namespaces
                 * (`ClientMessages` in the segment layouts). The Composer's copy ships only in the
                 * editor's canvas frame.
                 */}
                <NextIntlClientProvider messages={pickMessages(messages as MessageTree, clientNamespaces)}>
                    <BazaarProviders direction={direction} money={money}>
                        <a
                            href="#main"
                            className="sr-only z-toast rounded-control bg-accent px-4 py-2 text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
                        >
                            {t("skipToContent")}
                        </a>
                        {editor.editing ? <EditingBar locale={locale} shopName={editor.editing.shopName} /> : null}
                        {children}
                        <Suspense fallback={null}>
                            <SessionSeedHole />
                        </Suspense>
                        <Suspense fallback={null}>
                            <CurrentQuerySync />
                        </Suspense>
                    </BazaarProviders>
                    {/* Inside the messages provider: the in-place rich-text writer speaks `composer.*`. */}
                    {editor.edit ? <FrameAgentMount page="" locale={locale} /> : null}
                </NextIntlClientProvider>
                {editor.edit ? null : <AudienceBeacon />}
            </body>
        </html>
    );
}
