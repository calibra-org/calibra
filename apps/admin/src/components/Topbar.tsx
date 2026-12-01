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
 * The authenticated shell's top bar, one 56px band level with the sidebar's brand cell. Every
 * control is 36px tall and grouped by job: navigation + search at the inline start; at the inline
 * end the storefront actions (View shop, then the primary Customize shop), a divider, then the
 * personal ones (notifications, the account menu, which also holds language and theme). Below `lg`
 * the storefront actions drop their labels; below `sm` the search becomes an icon and "View shop"
 * moves into the account menu.
 */
export function Topbar({ user, shop }: TopbarProps) {
    return (
        <header className="flex h-14 shrink-0 items-center gap-1 border-border border-b bg-background px-3 sm:gap-2 sm:px-4 md:px-6">
            <MobileNav />
            <CommandMenuTrigger className="sm:min-w-0 sm:max-w-md sm:flex-1" />

            <div className="ms-auto flex shrink-0 items-center gap-1 sm:gap-2">
                <div className="flex items-center gap-1 sm:gap-2">
                    <ViewShopButton storefrontUrl={shop?.storefrontUrl} className="max-sm:hidden" />
                    <CustomizeShopButton />
                </div>
                <Separator orientation="vertical" className="mx-1 h-5 max-sm:hidden" />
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
