import { fillHostClass } from "@calibra/panel-kit/fill-page";
import { setRequestLocale } from "next-intl/server";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { ReactNode } from "react";

import { CommandMenuProvider } from "#/components/command/command-menu-provider";
import { AdminAccessProvider } from "#/components/composer/access";
import { ImpersonationBanner } from "#/components/ImpersonationBanner";
import { SheetsHost } from "#/components/sheets-host";
import { Sidebar } from "#/components/Sidebar";
import { Topbar } from "#/components/Topbar";
import { Toaster } from "#/components/ui/toast";
import { requireSession } from "#/lib/auth";
import { MoneyFormatProvider } from "#/lib/currency/provider";
import { getMoneyFormatConfig } from "#/lib/currency/server";
import { DateTimeFormatProvider } from "#/lib/datetime/provider";
import { getDateTimeConfig } from "#/lib/datetime/server";
import { QueryProvider } from "#/lib/queries/QueryProvider";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * Authenticated shell. Guards every page inside `(authenticated)`: unauthenticated requests are
 * redirected to `/login` from {@link requireSession}. The resolved user is passed down into the
 * `Topbar`'s user menu so the sign-out form can submit the right server action.
 */
export default async function AuthenticatedLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [{ session, impersonatedBy, isShopOwner, permissions }, moneyConfig, dateTimeConfig] = await Promise.all([
        requireSession(locale),
        getMoneyFormatConfig(),
        getDateTimeConfig(),
    ]);

    return (
        <NuqsAdapter>
            <AdminAccessProvider value={{ isShopOwner, permissions }}>
                <QueryProvider>
                    <DateTimeFormatProvider config={dateTimeConfig}>
                        <MoneyFormatProvider config={moneyConfig}>
                            <CommandMenuProvider userId={session.userId}>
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
                                 */}
                                <div className="flex h-dvh flex-col overflow-hidden">
                                    {/** RULE D — the impersonation banner spans full width above the chrome on every authenticated route. */}
                                    {impersonatedBy !== null ? <ImpersonationBanner shopName={session.tenantSlug} /> : null}
                                    <div className="flex min-h-0 flex-1">
                                        <Sidebar />
                                        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                                            <Topbar user={{ email: session.email, displayName: session.displayName }} />
                                            <main
                                                className={`min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-muted/20 p-6 dark:bg-transparent ${fillHostClass}`}
                                            >
                                                {children}
                                            </main>
                                        </div>
                                    </div>
                                </div>
                                <SheetsHost />
                                <Toaster />
                            </CommandMenuProvider>
                        </MoneyFormatProvider>
                    </DateTimeFormatProvider>
                </QueryProvider>
            </AdminAccessProvider>
        </NuqsAdapter>
    );
}
