import { contentShellProps } from "@raayti/panel-kit/content-width";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { AccountMenu } from "#/components/AccountMenu";
import { Toaster } from "#/components/ui/toast";
import { Box } from "#/icons";
import { requireAccountMe } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { AccountLink } from "#/lib/i18n/navigation";
import { QueryProvider } from "#/lib/queries/QueryProvider";
import { accountRoutes } from "#/lib/routes";

interface LayoutProps {
    children: ReactNode;
    params: Promise<{ locale: string }>;
}

/**
 * The account pages' shell (`/shops`, `/shops/new`, `/account`; `docs/multi-workspace.md` §5.2.6):
 * signed in, but in no shop. A slim bar with the brand (to the shop list) and the account menu, then
 * the page in a narrow column (the bar stays put; `<main>` scrolls). No sidebar, no shop: nothing here sends a shop header, and the query
 * cache is in memory only.
 */
export default async function AccountLayout({ children, params }: LayoutProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const { session, me } = await requireAccountMe(locale);
    const site = await getTranslations("Site");
    const name = me.account.display_name?.trim();
    return (
        <ClientMessages namespaces={["Topbar", "Theme", "Site", "Profile", "PanelKit"]}>
            <QueryProvider accountId={session.accountId} shop={null}>
                <div className="flex h-dvh flex-col bg-background">
                    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-border border-b bg-card px-4">
                        <AccountLink href={accountRoutes.shops.generate()} className="flex items-center gap-2">
                            <span className="grid size-8 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                                <Box className="size-4" aria-hidden="true" />
                            </span>
                            <span className="font-semibold text-body text-foreground-heading">{site("name")}</span>
                        </AccountLink>
                        <AccountMenu
                            displayName={name ? name : (me.account.email ?? me.account.phone ?? `#${me.account.id}`)}
                            email={me.account.email ?? ""}
                            avatar={me.account.avatar}
                            shopName={null}
                            storefrontUrl={null}
                        />
                    </header>
                    {/**
                     * `<main>` is the scroll container, as in the shop shell, so the bar above stays put and a
                     * page's sticky `RecordHeader` (its offsets assume `py-4` / `md:py-5`) sticks under it.
                     */}
                    <main {...contentShellProps} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:py-5">
                        {children}
                    </main>
                </div>
                <Toaster />
            </QueryProvider>
        </ClientMessages>
    );
}
