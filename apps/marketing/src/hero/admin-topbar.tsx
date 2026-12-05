import type { ReactNode } from "react";

import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { shop } from "#/mocks/demo-shop";

import { buttonClass, Kbd } from "./admin-ui";
import { HeroIcon } from "./hero-icon";

/** `STOREFRONT_ACTION_CLASS` (`apps/admin/src/components/composer/customize-shop.tsx`): quiet ghost actions. */
const STOREFRONT_ACTION = "text-muted-foreground [&_svg]:text-faint";

/**
 * The admin top bar (`apps/admin/src/components/Topbar.tsx`): a 52px band level with the sidebar's
 * brand cell. At the inline start the filled command-palette field (280px, «جست‌وجو یا رفتن به…»
 * and its `Ctrl K` caps, `command-menu-provider.tsx`); at the inline end «مشاهده فروشگاه» and
 * «ویرایش ظاهر فروشگاه», the 18px divider, the bell and the owner's avatar. Never a primary. The
 * theme toggle is dropped: the landing is light only. The bell's unread dot arrives with the order (S1).
 *
 * Under 768 the same bar restyles to the admin's phone bar (PLAN §3.2): the `MobileNav` menu trigger
 * (`Topbar.tsx`, a ghost `sm` icon button, `px-3 gap-1`), the shop's name where the sidebar's brand
 * cell would be, and the bell; the search field, the storefront actions, the divider and the avatar
 * drop out. The trigger and the name exist only for that width.
 *
 * The `empty` variant is the final CTA's day-one shop: the visitor's shop name, no bell dot
 * (nothing has happened yet) and no avatar (the demo owner's initial is not theirs). Its frame is
 * narrower than 960 below 1024, so there the storefront actions give way to the search field.
 */
export function AdminTopbar({
    variant = "demo",
    shopName = shop.name,
}: { variant?: "demo" | "empty"; shopName?: ReactNode } = {}) {
    const empty = variant === "empty";
    return (
        <div className="flex h-13 shrink-0 select-none items-center gap-2 border-sidebar-border border-b bg-sidebar px-5 max-md:gap-1 max-md:px-3">
            <span className={cn(buttonClass("ghost", "icon-sm"), "text-foreground md:hidden")}>
                <HeroIcon name="menu" />
            </span>
            <span className="truncate font-semibold text-foreground text-ui md:hidden">{shopName}</span>
            <div className="flex h-[34px] w-[280px] min-w-0 items-center gap-2 rounded-md border border-input bg-field px-2.5 text-faint text-ui shadow-xs max-md:hidden">
                <HeroIcon name="search" className="size-4 shrink-0 text-faint" />
                <span className="flex-1 truncate text-start">{adminString("Command.trigger")}</span>
                <Kbd keys={["Ctrl", "K"]} />
            </div>

            <div className="ms-auto flex shrink-0 items-center gap-1">
                <span className={cn(buttonClass("ghost", "sm"), STOREFRONT_ACTION, "max-md:hidden", empty && "max-lg:hidden")}>
                    <HeroIcon name="store" className="size-4" />
                    {adminString("Topbar.viewShop")}
                </span>
                <span className={cn(buttonClass("ghost", "sm"), STOREFRONT_ACTION, "max-md:hidden", empty && "max-lg:hidden")}>
                    <HeroIcon name="palette" className="size-4" />
                    {adminString("Composer.customize")}
                </span>
                <span className={cn("mx-1.5 h-[18px] w-px shrink-0 bg-border max-md:hidden", empty && "max-lg:hidden")} />
                <span
                    data-bell={empty ? undefined : ""}
                    className={cn(buttonClass("ghost", "icon-sm"), "relative text-faint", !empty && "hx-bell cursor-pointer")}
                >
                    <HeroIcon name="bell" />
                    {empty ? null : (
                        <span
                            data-beat="s1"
                            className="hx-dot pointer-events-none absolute end-1 top-1 size-2 rounded-full bg-notification-dot ring-2 ring-sidebar"
                        />
                    )}
                </span>
                {empty ? null : (
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted font-bold text-meta text-muted-foreground max-md:hidden">
                        {shop.ownerInitial}
                    </span>
                )}
            </div>
        </div>
    );
}
