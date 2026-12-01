import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { SiteFooter } from "#/templates/bazaar/composer/footer/site-footer";
import { BottomNav } from "#/templates/bazaar/shell/bottom-nav";
import { DeliverToHole } from "#/templates/bazaar/shell/deliver-to-hole";
import { Header } from "#/templates/bazaar/shell/header";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";

/**
 * The storefront chrome for every browsing page: the header (mobile search/back bar or the desktop
 * two-row header with the mega menu), the page, the footer and the mobile bottom nav. The main area
 * is full width — views place their own `Container`s so full-bleed bands are possible. It is at
 * least a viewport tall, so the footer never starts on screen and then jumps when streamed content
 * replaces a shorter loading skeleton (or a not-found view replaces it).
 *
 * Public and cached with the page shell (`getBazaarShell` reads only cached, per-shop data). The
 * shopper's own parts are holes: the deliver-to controls stream in after the shell, and the account
 * button / cart badge read the session the layout's seed hole writes into the query cache. The
 * footer is the design's site-wide zone (Composer), from the design the page already resolved.
 */
export default async function ShopLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
    const [shell, { locale }] = await Promise.all([getBazaarShell(), params]);
    return (
        <ClientMessages segment="shop">
            <Header
                brand={shell.brand}
                tree={shell.tree}
                deliverTo={<DeliverToHole className="ms-auto max-w-72 shrink-0" />}
                deliverToLine={<DeliverToHole variant="line" />}
            />
            <main id="main" className="min-h-[calc(100dvh-var(--sticky-top))] pb-bottom-nav lg:pb-0">
                {children}
            </main>
            <SiteFooter shell={shell} locale={locale} />
            <BottomNav />
        </ClientMessages>
    );
}
