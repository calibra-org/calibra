import { contentShellProps } from "@raayti/panel-kit/content-width";
import { fillHostClass } from "@raayti/panel-kit/fill-page";
import { PrimaryActionAudit } from "@raayti/panel-kit/primary-action-audit";
import { setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { ReactNode } from "react";

import { CommandMenuProvider } from "#/components/command/command-menu-provider";
import { ImpersonationBanner } from "#/components/ImpersonationBanner";
import { MainScrollReset } from "#/components/nav/main-scroll-reset";
import { NavCollapseProvider } from "#/components/nav/nav-collapse-provider";
import { NAV_STATE_COOKIE, parseNavCookie } from "#/components/nav/nav-state";
import { SheetsHost } from "#/components/sheets-host";
import { Sidebar } from "#/components/Sidebar";
import { Topbar } from "#/components/Topbar";
import { TrialPausedBanner } from "#/components/TrialPausedBanner";
import { Toaster } from "#/components/ui/toast";
import { requireSession } from "#/lib/auth";
import { MoneyFormatProvider } from "#/lib/currency/provider";
import { getMoneyFormatConfig } from "#/lib/currency/server";
import { DateTimeFormatProvider } from "#/lib/datetime/provider";
import { getDateTimeConfig } from "#/lib/datetime/server";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { ADMIN_SHELL_MESSAGES } from "#/lib/i18n/client-namespaces";
import { QueryProvider } from "#/lib/queries/QueryProvider";
import { getShopInfo } from "#/lib/shop/server";
import { ShopInfoProvider } from "#/lib/shop/shop-info-context";
import { getShopSubscription } from "#/lib/shop/subscription";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * Authenticated shell. Guards every page inside `(authenticated)`: unauthenticated requests are
 * redirected to `/login` from {@link requireSession}. The resolved user and the shop (name + live
 * storefront URL, fetched alongside) are passed down into the `Topbar`'s account menu and "View shop".
 */
export default async function AuthenticatedLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [{ session, impersonatedBy }, moneyConfig, dateTimeConfig, shop, subscription, cookieStore] = await Promise.all([
        requireSession(locale),
        getMoneyFormatConfig(),
        getDateTimeConfig(),
        getShopInfo(),
        getShopSubscription(),
        cookies(),
    ]);
    /** The sidebar's saved group state, so the first paint matches and nothing jumps after hydration. */
    const navClosed = parseNavCookie(cookieStore.get(NAV_STATE_COOKIE)?.value, session.userId);

    return (
        <ClientMessages namespaces={ADMIN_SHELL_MESSAGES}>
            <NuqsAdapter>
                <QueryProvider>
                    <DateTimeFormatProvider config={dateTimeConfig}>
                        <MoneyFormatProvider config={moneyConfig}>
                            <ShopInfoProvider shop={shop}>
                                <CommandMenuProvider userId={session.userId}>
                                    <NavCollapseProvider userId={session.userId} initialClosed={navClosed}>
                                        {/**
                                         * `min-w-0` on every flex child along the chain is critical. Without it, a wide
                                         * descendant (like the products table on narrow viewports) pushes the flex column
                                         * past the viewport edge, taking the top bar / page header / toolbar buttons with
                                         * it. `min-w-0` lets the flex child shrink below its content width so `overflow-x`
                                         * actually clips/scrolls instead of expanding the parent.
                                         *
                                         * `min-h-0` is the same trick on the other axis, and the shell is pinned to
                                         * `h-dvh` (not `min-h-dvh`) to make it bite. With `min-h-dvh` the shell grows to
                                         * whatever its tallest child needs, so the *document* scrolls and no descendant
                                         * ever overflows — which is why the sidebar's own `overflow-y-auto` did nothing
                                         * and the chrome drifted off-screen. Pinning the shell to exactly one viewport
                                         * makes the sidebar and `<main>` the scroll containers instead, so the rail keeps
                                         * a fixed height no matter how many nav groups it holds.
                                         *
                                         * `<main>` also takes over the "no horizontal page scroll" guard `globals.css` puts
                                         * on `html, body`: a 1px stray (a hidden fixed input inside a blurred sticky bar)
                                         * would otherwise grow a horizontal scrollbar at its bottom. Wide content scrolls
                                         * inside its own container (the data grid does).
                                         *
                                         * On a list page (`<FillPage>` from panel-kit) `<main>` turns into a flex column
                                         * through `:has([data-fill-page])` (`fillHostClass`), so the page takes exactly the
                                         * height left under the banner and top bar and its table scrolls inside its card.
                                         *
                                         * `<main>` is also the content column (`contentShellProps`, panel-kit `content-width`):
                                         * it stays full width, so its scrollbar keeps to the window edge. Below `md` its
                                         * inline padding is `px-4`; from `md` the column's rule takes over (it beats any
                                         * `md:px-*`): the 24px gutter, growing on a very wide screen so the page is centred
                                         * under `--content-max` (112rem for a fill page).
                                         *
                                         * The shell and `<main>` are both `relative`. An absolutely positioned element
                                         * with no positioned ancestor (a `sr-only` label, a hidden input) is placed
                                         * against the page, not against `<main>`, so `<main>`'s overflow never clips it:
                                         * one under the fold made the whole document taller than the viewport and the
                                         * window scrolled past the shell, leaving blank space under the sidebar. Being the
                                         * containing block makes every such element scroll and clip inside its container.
                                         */}
                                        <div className="relative flex h-dvh flex-col overflow-hidden">
                                            {/** RULE D — the impersonation banner spans full width above the chrome on every authenticated route. */}
                                            {impersonatedBy !== null ? (
                                                <ImpersonationBanner shopName={session.tenantSlug} />
                                            ) : null}
                                            {/** The trial ended unpaid: the storefront is closed to customers until a payment is recorded. */}
                                            {subscription?.paused_reason === "trial_expired" ? <TrialPausedBanner /> : null}
                                            <div className="flex min-h-0 flex-1">
                                                <Sidebar />
                                                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                                                    <Topbar
                                                        user={{ email: session.email, displayName: session.displayName }}
                                                        shop={shop}
                                                    />
                                                    <main
                                                        {...contentShellProps}
                                                        className={`relative min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-background px-4 py-4 md:py-5 ${fillHostClass}`}
                                                    >
                                                        {children}
                                                        <MainScrollReset />
                                                    </main>
                                                </div>
                                            </div>
                                        </div>
                                        <SheetsHost />
                                        <Toaster />
                                        {/** Dev-only: warns when a view shows more than one primary button (design-system spec §7.2). */}
                                        <PrimaryActionAudit />
                                    </NavCollapseProvider>
                                </CommandMenuProvider>
                            </ShopInfoProvider>
                        </MoneyFormatProvider>
                    </DateTimeFormatProvider>
                </QueryProvider>
            </NuqsAdapter>
        </ClientMessages>
    );
}
