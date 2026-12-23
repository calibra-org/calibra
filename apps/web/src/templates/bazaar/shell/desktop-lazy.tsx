"use client";

import { ChevronDown, Menu as MenuIcon, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";

import type { ShopSession } from "#/lib/client/session";
import { cn } from "#/templates/bazaar/lib/cn";

import type { CategoryNode } from "../lib/category-tree";
import { DESKTOP_QUERY, useMediaQuery } from "../lib/use-media-query";
import { FOCUS_RING } from "../ui/styles";

/**
 * Desktop-only header widgets, loaded only where they can show. Their Base UI code (navigation
 * menu, menu + floating positioning) is mounted once the desktop breakpoint matches after
 * hydration; phones never download it. Until then each renders its trigger as a look-alike button,
 * so the server HTML and the first paint already show the control in place.
 */

/** The mega menu trigger's look, shared with the real trigger in `mega-menu.tsx`. */
export const MEGA_TRIGGER_CLASS = cn(
    "relative flex h-11 items-center gap-2 px-1 text-body font-bold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:scale-x-0 after:bg-accent after:transition-transform data-popup-open:after:scale-x-100",
    FOCUS_RING,
);

/** The account menu trigger's look, shared with the real trigger in `account-menu.tsx`. */
export const ACCOUNT_TRIGGER_CLASS = cn("inline-flex h-11 items-center gap-1 rounded-control px-2 hover:bg-muted", FOCUS_RING);

/** What the account menu's button shows, shared by the real trigger and its stand-ins. */
export function AccountTriggerIcons() {
    return (
        <>
            <UserRound aria-hidden="true" className="size-6" />
            <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
        </>
    );
}

function MegaMenuPlaceholder() {
    const t = useTranslations("bazaar.shell");
    return (
        <button type="button" className={MEGA_TRIGGER_CLASS}>
            <MenuIcon aria-hidden="true" className="size-5" />
            {t("categories")}
        </button>
    );
}

function AccountMenuPlaceholder() {
    const t = useTranslations("bazaar.shell");
    return (
        <button type="button" aria-label={t("accountMenu")} className={ACCOUNT_TRIGGER_CLASS}>
            <AccountTriggerIcons />
        </button>
    );
}

const MegaMenuImpl = dynamic(() => import("./mega-menu").then((m) => m.MegaMenu), {
    ssr: false,
    loading: MegaMenuPlaceholder,
});

const AccountMenuImpl = dynamic(() => import("./account-menu").then((m) => m.SignedInAccountMenu), {
    ssr: false,
    loading: AccountMenuPlaceholder,
});

/** The desktop category mega menu (see `MegaMenu`), mounted from the `lg` breakpoint only. */
export function LazyMegaMenu({ tree }: { tree: CategoryNode[] }) {
    const desktop = useMediaQuery(DESKTOP_QUERY);
    return desktop ? <MegaMenuImpl tree={tree} /> : <MegaMenuPlaceholder />;
}

/** A signed-in shopper's desktop account menu (see `SignedInAccountMenu`), mounted from `lg` only. */
export function LazyAccountMenu({ session }: { session: ShopSession }) {
    const desktop = useMediaQuery(DESKTOP_QUERY);
    return desktop ? <AccountMenuImpl session={session} /> : <AccountMenuPlaceholder />;
}
