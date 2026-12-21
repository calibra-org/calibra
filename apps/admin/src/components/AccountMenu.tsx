"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuGroupLabel,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { LayoutGrid, LifeBuoy, LogOut, Store, User } from "#/icons";
import { logoutAction } from "#/lib/auth-actions";
import { getPathname, useAccountRouter, usePathname, useRouter } from "#/lib/i18n/navigation";
import type { AdminProfile } from "#/lib/queries/profile";
import { accountRoutes, routes } from "#/lib/routes";
import { useShopSlugOptional } from "#/lib/shop/shop-context";
import { storefrontHomeUrl } from "#/lib/shop/shop-info";
import { cn } from "#/lib/utils";

import { UserAvatar } from "./UserAvatar";

/** The language choices, each named in its own language (a Persian reader finds «فارسی» in an English UI). */
const LANGUAGES: readonly { locale: Locale; label: string }[] = [
    { locale: "fa", label: "فارسی" },
    { locale: "en", label: "English" },
];

interface AccountMenuProps {
    displayName: string;
    email: string;
    /** The account photo (`StaffAccount.avatar`), resolved server-side with the shell. */
    avatar?: AdminProfile["avatar"];
    shopName: string | null;
    storefrontUrl: string | null;
}

/**
 * The account menu, in the shop shell's top bar and the account pages' bar: the person's avatar
 * (photo, else initials) that opens who is signed in (name, email, shop), the account page, all
 * shops, this shop's support tickets, "View shop" (the bar hides its own button on phones), language as a radio group, and sign
 * out. The identity comes from the server render (the account is global, so it is the same in every
 * shop); the account page refreshes the render after an edit.
 */
export function AccountMenu({ displayName, email, avatar = null, shopName, storefrontUrl }: AccountMenuProps) {
    const t = useTranslations("Topbar");
    const locale = useLocale() as Locale;
    const pathname = usePathname();
    const shop = useShopSlugOptional();
    const router = useAccountRouter();
    const shopRouter = useRouter();
    const [signingOut, startSignOut] = useTransition();
    const image = avatar;
    const name = displayName.trim() && !displayName.includes("@") ? displayName.trim() : null;
    const shopHref = storefrontHomeUrl(storefrontUrl);

    /** Sign out, then leave with a full navigation so no state of the session survives. */
    function signOut() {
        startSignOut(async () => {
            const { redirectTo } = await logoutAction(locale);
            window.location.assign(redirectTo);
        });
    }

    /**
     * A full navigation to the same page in the other language, keeping the query string, so
     * `<html lang>` / `dir` flip with the server render instead of mid-hydration.
     */
    function switchLanguage(next: unknown) {
        if (next === locale || (next !== "fa" && next !== "en")) return;
        window.location.assign(`${getPathname({ href: pathname, locale: next, shop })}${window.location.search}`);
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                data-testid="account-menu-trigger"
                aria-label={t("accountMenu", { name: name ?? email })}
                className={cn(
                    "ms-1.5 grid size-7 shrink-0 place-items-center rounded-full outline-none transition-opacity motion-reduce:transition-none pointer-coarse:size-8",
                    "hover:opacity-85 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
                )}
            >
                <UserAvatar image={image} displayName={displayName} email={email} px={28} className="size-7 text-meta" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8} className="w-72 max-w-[calc(100vw-1.5rem)] p-1.5">
                <div className="flex items-center gap-3 px-2 pt-1.5 pb-2.5">
                    <UserAvatar image={image} displayName={displayName} email={email} px={36} className="size-9 text-ui" />
                    <div className="flex min-w-0 flex-col">
                        {name !== null && <span className="truncate font-medium text-ui">{name}</span>}
                        <bdi
                            dir="ltr"
                            className={cn(
                                "truncate text-start",
                                name === null ? "font-medium text-sm" : "text-muted-foreground text-xs",
                            )}
                            title={email}
                        >
                            {email}
                        </bdi>
                        {shopName !== null && (
                            <span className="mt-0.5 flex min-w-0 items-center gap-1 text-meta text-muted-foreground">
                                <Store className="size-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{shopName}</span>
                            </span>
                        )}
                    </div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push(accountRoutes.account.generate())}>
                    <User className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span>{t("profile")}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() => router.push(accountRoutes.shops.generate())}
                    data-testid="account-menu-all-shops"
                >
                    <LayoutGrid className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span>{t("allShops")}</span>
                </DropdownMenuItem>
                {shop !== null && (
                    <DropdownMenuItem
                        onClick={() => shopRouter.push(routes.support.list.generate() as never)}
                        data-testid="account-menu-support"
                    >
                        <LifeBuoy className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span>{t("supportTickets")}</span>
                    </DropdownMenuItem>
                )}
                {shopHref !== null && (
                    <DropdownMenuItem
                        render={<a href={shopHref} target="_blank" rel="noopener" aria-label={t("viewShopLabel")} />}
                        data-testid="account-menu-view-shop"
                    >
                        <Store className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span>{t("viewShop")}</span>
                    </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuGroupLabel className="text-meta normal-case tracking-normal">
                        {t("language")}
                    </DropdownMenuGroupLabel>
                    <DropdownMenuRadioGroup value={locale} onValueChange={switchLanguage}>
                        {LANGUAGES.map((option) => (
                            <DropdownMenuRadioItem key={option.locale} value={option.locale} closeOnClick>
                                <bdi lang={option.locale}>{option.label}</bdi>
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    variant="danger"
                    onClick={signOut}
                    disabled={signingOut}
                    closeOnClick={false}
                    data-testid="account-menu-sign-out"
                >
                    <LogOut className="size-4" aria-hidden="true" />
                    <span>{t("signOut")}</span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
