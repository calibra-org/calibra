"use client";

import { ChevronDown, Heart, LogOut, MapPin, Package, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { logout } from "#/actions/auth";
import type { ShopSession } from "#/lib/client/session";
import { localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { Menu } from "../ui/menu";

import { ACCOUNT_TRIGGER_CLASS } from "./desktop-lazy";

/**
 * A signed-in shopper's desktop account menu (hover or click): their name and phone, orders, lists,
 * addresses and sign out. Loaded on desktop only, through `LazyAccountMenu`.
 */
export function SignedInAccountMenu({ session }: { session: ShopSession }) {
    const t = useTranslations("bazaar.shell");
    const tn = useTranslations("accountNav");
    const locale = useLocale();
    return (
        <Menu
            openOnHover
            trigger={
                <button type="button" aria-label={t("accountMenu")} className={ACCOUNT_TRIGGER_CLASS}>
                    <UserRound aria-hidden="true" className="size-6" />
                    <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
                </button>
            }
            header={
                <ShopLink
                    href={routes.account.overview.generate()}
                    className="flex flex-col rounded-control px-3 py-2.5 hover:bg-muted"
                >
                    <span className="truncate text-body font-bold">{session.name ?? tn("guestName")}</span>
                    {session.phone ? (
                        <span dir="ltr" className="text-start text-body-sm text-muted-foreground tabular-nums">
                            {localDigits(session.phone, locale)}
                        </span>
                    ) : null}
                </ShopLink>
            }
            entries={[
                {
                    label: tn("orders"),
                    icon: <Package aria-hidden="true" className="size-5 text-muted-foreground" />,
                    href: routes.account.orders.generate(),
                },
                {
                    label: tn("lists"),
                    icon: <Heart aria-hidden="true" className="size-5 text-muted-foreground" />,
                    href: routes.account.lists.generate(),
                },
                {
                    label: tn("addresses"),
                    icon: <MapPin aria-hidden="true" className="size-5 text-muted-foreground" />,
                    href: routes.account.addresses.generate(),
                },
                { kind: "separator" },
                {
                    label: tn("logout"),
                    icon: <LogOut aria-hidden="true" className="size-5" />,
                    tone: "danger",
                    onSelect: () => void logout(),
                },
            ]}
        />
    );
}
