import type { ReactNode } from "react";

import { getMe } from "#/lib/data";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { BottomNav } from "#/templates/bazaar/shell/bottom-nav";
import { Footer } from "#/templates/bazaar/shell/footer";
import { Header } from "#/templates/bazaar/shell/header";
import { getBazaarShell, getShellDeliverTo } from "#/templates/bazaar/shell/load-shell";

/**
 * The storefront chrome for every browsing page: the header (mobile search/back bar or the desktop
 * two-row header with the mega menu), the page, the footer and the mobile bottom nav. The main area
 * is full width — views place their own `Container`s so full-bleed bands are possible. It is at
 * least a viewport tall, so the footer never starts on screen and then jumps when streamed content
 * replaces a shorter loading skeleton (or a not-found view replaces it).
 *
 * The shell's public data (`getBazaarShell`) and the shopper's own parts (deliver-to, signed-in
 * state) load side by side but separately, so the public part can be cached per shop later.
 */
export default async function ShopLayout({ children }: { children: ReactNode }) {
    const [shell, deliverTo, me] = await Promise.all([getBazaarShell(), getShellDeliverTo(), getMe()]);
    return (
        <ClientMessages segment="shop">
            <Header brand={shell.brand} tree={shell.tree} deliverTo={deliverTo} signedIn={me !== null} />
            <main id="main" className="min-h-[calc(100dvh-var(--sticky-top))] pb-bottom-nav lg:pb-0">
                {children}
            </main>
            <Footer brand={shell.brand} tree={shell.tree} />
            <BottomNav />
        </ClientMessages>
    );
}
