import { contentShellProps } from "@raayti/panel-kit/content-width";
import { fillHostClass } from "@raayti/panel-kit/fill-page";
import { PrimaryActionAudit } from "@raayti/panel-kit/primary-action-audit";
import type { Locale } from "@raayti/shared/i18n";
import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { ReactNode } from "react";

import { CommandMenuProvider } from "#/components/command/command-menu-provider";
import { ImpersonationBanner } from "#/components/ImpersonationBanner";
import { MainScrollReset } from "#/components/nav/main-scroll-reset";
import { NavCollapseProvider } from "#/components/nav/nav-collapse-provider";
import { NAV_STATE_COOKIE, parseNavCookie } from "#/components/nav/nav-state";
import { PlanLimitNotice } from "#/components/PlanLimitNotice";
import { SheetsHost } from "#/components/sheets-host";
import { Sidebar } from "#/components/Sidebar";
import { TabNews } from "#/components/tab-news";
import { Topbar } from "#/components/Topbar";
import { TrialPausedBanner } from "#/components/TrialPausedBanner";
import { Toaster } from "#/components/ui/toast";
import { requireMembership } from "#/lib/auth";
import { MoneyFormatProvider } from "#/lib/currency/provider";
import { getMoneyFormatConfig } from "#/lib/currency/server";
import { DateTimeFormatProvider } from "#/lib/datetime/provider";
import { getDateTimeConfig } from "#/lib/datetime/server";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { ADMIN_SHELL_MESSAGES } from "#/lib/i18n/client-namespaces";
import { QueryProvider } from "#/lib/queries/QueryProvider";
import { isAllowed } from "#/lib/shop/capabilities";
import type { MemberRole } from "#/lib/shop/capabilities";
import { getShopInfo } from "#/lib/shop/server";
import { ShopProvider } from "#/lib/shop/shop-context";
import { ShopInfoProvider } from "#/lib/shop/shop-info-context";
import { getShopSubscription } from "#/lib/shop/subscription";
import { shopTabMetadata } from "#/lib/tab/shop-title";
import { ShopUnavailable } from "#/views/shops/shop-unavailable";

/** Every page's tab in this shop carries the shop's name. */
export async function generateMetadata({ params }: Pick<LayoutProps, "params">): Promise<Metadata> {
    const { locale, shop } = await params;
    return shopTabMetadata(locale as Locale, shop);
}

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string; shop: string }>;
}

/**
 * The shop shell (`docs/multi-workspace.md` §5.2.5). Guards every page under `/<shop>/…` with
 * {@link requireMembership}: signed out → `/login?next=…`, not a member (or no such shop) →
 * `notFound()`, caught by `[shop]/not-found.tsx` with one copy for both, a suspended or closed shop
 * → the shop-unavailable view. The four shell reads run beside it, each for this shop.
 *
 * Everything per shop is keyed on the shop: `QueryProvider key={shop}` with its own IndexedDB store
 * (`raayti-admin-query-cache:<account>:<shop>`), the command palette's memory, and the API client's
 * active shop (`ShopProvider`). Nav collapse is per person, keyed on the account.
 */
export default async function ShopShellLayout({ children, params }: LayoutProps) {
    const { locale, shop: shopSlug } = await params;
    setRequestLocale(locale);
    const [access, moneyConfig, dateTimeConfig, shop, subscription, cookieStore] = await Promise.all([
        requireMembership(locale, shopSlug),
        getMoneyFormatConfig(shopSlug),
        getDateTimeConfig(shopSlug),
        getShopInfo(shopSlug),
        getShopSubscription(shopSlug),
        cookies(),
    ]);
    if (access.kind === "unavailable") {
        return <ShopUnavailable reason={access.reason} locale={locale} />;
    }
    const { membership, me, session, impersonation } = access;
    const accountId = membership.account.id;
    const shopName = shop?.name ?? membership.shop.name;
    const impersonatedBy = membership.impersonated_by ?? null;
    /** The sidebar's saved group state, so the first paint matches and nothing jumps after hydration. */
    const navClosed = parseNavCookie(cookieStore.get(NAV_STATE_COOKIE)?.value, accountId);
    const accountName = membership.account.display_name?.trim();
    const user = {
        email: membership.account.email ?? session?.email ?? "",
        displayName: accountName ? accountName : (membership.account.email ?? membership.account.phone ?? `#${accountId}`),
        avatar: membership.account.avatar,
    };
    const memberships = me?.memberships ?? [
        {
            membership_id: membership.membership.id,
            role: membership.membership.role,
            shop: {
                id: membership.shop.id,
                slug: membership.shop.slug,
                name: shopName,
                logo: null,
                status: membership.shop.status,
            },
        },
    ];

    return (
        <ClientMessages namespaces={ADMIN_SHELL_MESSAGES}>
            <NuqsAdapter>
                <ShopProvider
                    value={{
                        shop: shopSlug,
                        shopName,
                        membership: { id: membership.membership.id, role: membership.membership.role as MemberRole },
                        capabilities: membership.capabilities,
                        memberships,
                        account: membership.account,
                        pendingInvitations: impersonatedBy === null ? (me?.pending_invitations ?? 0) : 0,
                        shopsMeter: impersonatedBy === null ? (me?.shops ?? { used: 0, max: 0 }) : { used: 0, max: 0 },
                        impersonatedBy: impersonation !== null ? impersonatedBy : null,
                        planName: subscription?.plan_name ?? null,
                    }}
                >
                    <QueryProvider key={shopSlug} accountId={accountId} shop={shopSlug}>
                        <DateTimeFormatProvider config={dateTimeConfig}>
                            <MoneyFormatProvider config={moneyConfig}>
                                <ShopInfoProvider shop={shop}>
                                    <CommandMenuProvider userId={`${accountId}:${shopSlug}`}>
                                        <NavCollapseProvider userId={accountId} initialClosed={navClosed}>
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
                                                {impersonation !== null && impersonatedBy !== null ? (
                                                    <ImpersonationBanner shopName={shopName} />
                                                ) : null}
                                                {/** The trial ended unpaid: the storefront is closed to customers until a payment is recorded. */}
                                                {subscription?.paused_reason === "trial_expired" ? (
                                                    <TrialPausedBanner
                                                        canPay={isAllowed(membership.capabilities, "billing.manage")}
                                                    />
                                                ) : null}
                                                <div className="flex min-h-0 flex-1">
                                                    <Sidebar />
                                                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                                                        <Topbar user={user} shop={shop} />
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
                                            <TabNews />
                                            <PlanLimitNotice />
                                            {/** Dev-only: warns when a view shows more than one primary button (design-system spec §7.2). */}
                                            <PrimaryActionAudit />
                                        </NavCollapseProvider>
                                    </CommandMenuProvider>
                                </ShopInfoProvider>
                            </MoneyFormatProvider>
                        </DateTimeFormatProvider>
                    </QueryProvider>
                </ShopProvider>
            </NuqsAdapter>
        </ClientMessages>
    );
}
