import { Separator } from "#/components/ui/separator";
import type { ShopInfo } from "#/lib/shop/shop-info";

import { AccountMenu } from "./AccountMenu";
import { CommandMenuTrigger } from "./command/command-menu-provider";
import { CustomizeShopButton, ViewShopButton } from "./composer/customize-shop";
import { MobileNav } from "./MobileNav";
import { NotificationBell } from "./NotificationBell";

interface TopbarProps {
    user: { email: string; displayName: string };
    /** The shop's name and live storefront URL; `null` when the lookup failed (the bar degrades quietly). */
    shop: ShopInfo | null;
}

/**
 * The authenticated shell's top bar (spec §4.4): one quiet 44px band level with the sidebar's brand
 * cell. Every control is `sm` (28px) and ghost — the top bar never holds a primary, so the page's own
 * primary stays the one loud action. Grouped by job: navigation + search at the inline start; at the
 * inline end the storefront actions (View shop, Customize shop), a divider, then the personal ones
 * (notifications, the account menu, which also holds language and theme). Below `lg` the storefront
 * actions drop their labels; below `sm` the search becomes an icon and "View shop" moves into the
 * account menu.
 */
export function Topbar({ user, shop }: TopbarProps) {
    return (
        <header className="flex h-11 shrink-0 items-center gap-1 border-sidebar-border border-b bg-background px-3 sm:gap-1.5 sm:px-4">
            <MobileNav />
            <CommandMenuTrigger className="sm:w-64 sm:min-w-0 sm:max-w-md" />

            <div className="ms-auto flex shrink-0 items-center gap-1">
                <div className="flex items-center gap-0.5">
                    <ViewShopButton storefrontUrl={shop?.storefrontUrl} className="max-sm:hidden" />
                    <CustomizeShopButton />
                </div>
                <Separator orientation="vertical" className="mx-1.5 h-4 max-sm:hidden" />
                <NotificationBell />
                <AccountMenu
                    displayName={user.displayName}
                    email={user.email}
                    shopName={shop?.name ?? null}
                    storefrontUrl={shop?.storefrontUrl ?? null}
                />
            </div>
        </header>
    );
}
