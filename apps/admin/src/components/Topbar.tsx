import type { ShopAccount } from "#/lib/shop/shop-context";
import type { ShopInfo } from "#/lib/shop/shop-info";

import { AccountMenu } from "./AccountMenu";
import { CommandMenuTrigger } from "./command/command-menu-provider";
import { CustomizeShopButton, ViewShopButton } from "./composer/customize-shop";
import { MobileNav } from "./MobileNav";
import { NotificationBell } from "./NotificationBell";
import { SupportMenu, SupportReporterBridge } from "./SupportMenu";
import { ThemeToggle } from "./ThemeToggle";

interface TopbarProps {
    user: { email: string; displayName: string; avatar?: ShopAccount["avatar"] };
    /** The shop's name and live storefront URL; `null` when the lookup failed (the bar degrades quietly). */
    shop: ShopInfo | null;
}

/**
 * The authenticated shell's top bar (spec §4.4), laid out as the approved Calm Neutral prototype: a
 * 52px band on the canvas colour, level with the sidebar's brand cell and closed by the same subtle
 * hairline. At the inline start the filled search field (the command palette, with its shortcut
 * keycaps); at the inline end the quiet storefront actions (View shop, Customize shop), a thin
 * divider, then the theme toggle, the support menu, the notification bell and the account avatar. Every control is a
 * 28px ghost — the top bar never holds a primary, so the page's own primary stays the one loud
 * action. Below `lg` the storefront actions drop their labels; below `sm` the search becomes an icon
 * and "View shop" moves into the account menu.
 */
export function Topbar({ user, shop }: TopbarProps) {
    return (
        <header
            data-slot="app-topbar"
            className="flex h-13 select-none shrink-0 items-center gap-1 border-sidebar-border border-b bg-sidebar px-3 sm:gap-2 sm:px-5"
        >
            <MobileNav />
            <CommandMenuTrigger className="sm:w-[280px] sm:min-w-0 sm:max-w-full" />

            <div className="ms-auto flex shrink-0 items-center gap-1">
                <ViewShopButton storefrontUrl={shop?.storefrontUrl} className="max-sm:hidden" />
                <CustomizeShopButton />
                <span aria-hidden="true" className="mx-1.5 h-[18px] w-px shrink-0 bg-border max-sm:hidden" />
                <ThemeToggle variant="ghost" />
                <SupportMenu />
                <SupportReporterBridge />
                <NotificationBell />
                <AccountMenu
                    displayName={user.displayName}
                    email={user.email}
                    avatar={user.avatar ?? null}
                    shopName={shop?.name ?? null}
                    storefrontUrl={shop?.storefrontUrl ?? null}
                />
            </div>
        </header>
    );
}
