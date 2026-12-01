"use client";

import type { Locale } from "@calibra/shared/i18n";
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
import { LogOut, Monitor, Moon, Store, Sun, User } from "#/icons";
import { logoutAction } from "#/lib/auth-actions";
import { getPathname, usePathname, useRouter } from "#/lib/i18n/navigation";
import { storefrontHomeUrl } from "#/lib/shop/shop-info";
import type { ThemePreference } from "#/lib/theme-preference";
import { useThemePreference } from "#/lib/use-theme-preference";
import { cn } from "#/lib/utils";

/** The language choices, each named in its own language (a Persian reader finds «فارسی» in an English UI). */
const LANGUAGES: readonly { locale: Locale; label: string }[] = [
    { locale: "fa", label: "فارسی" },
    { locale: "en", label: "English" },
];

const THEMES: readonly { value: ThemePreference; icon: typeof Sun }[] = [
    { value: "light", icon: Sun },
    { value: "dark", icon: Moon },
    { value: "system", icon: Monitor },
];

/**
 * Up to two initials for the avatar: the first letters of the name's first two words, or the first
 * letter of the email's local part when the name is empty or is the email itself.
 */
export function accountInitials(displayName: string, email: string): string {
    const name = displayName.trim();
    const source = name.length > 0 && !name.includes("@") ? name : (email.split("@")[0] ?? "");
    const words = source.split(/[\s._-]+/).filter(Boolean);
    const letters = (name.includes("@") || name.length === 0 ? words.slice(0, 1) : words.slice(0, 2)).map((word) =>
        Array.from(word)[0]?.toLocaleUpperCase(),
    );
    return letters.join("") || "?";
}

interface AccountMenuProps {
    displayName: string;
    email: string;
    shopName: string | null;
    storefrontUrl: string | null;
}

/**
 * The top bar's account menu: an initials avatar that opens who is signed in (name, email, shop),
 * the profile link, "View shop" (the bar hides its own button on phones), language and theme as
 * radio groups, and sign out. Language and theme live here rather than as top-level buttons, so the
 * bar keeps only the actions an owner reaches for every day.
 */
export function AccountMenu({ displayName, email, shopName, storefrontUrl }: AccountMenuProps) {
    const t = useTranslations("Topbar");
    const themeT = useTranslations("Theme");
    const locale = useLocale() as Locale;
    const pathname = usePathname();
    const router = useRouter();
    const { theme, setTheme } = useThemePreference();
    const [signingOut, startSignOut] = useTransition();
    const initials = accountInitials(displayName, email);
    const name = displayName.trim() && !displayName.includes("@") ? displayName.trim() : null;
    const shopHref = storefrontHomeUrl(storefrontUrl);

    /**
     * Sign out then navigate on the client. A server-action redirect would sub-render `/login`
     * through Next's loopback origin and flash the platform "unknown shop"; a real browser
     * navigation preserves the shop's `Host`. See the `redirectTo` note on `loginAction`.
     */
    function signOut() {
        startSignOut(async () => {
            const { redirectTo } = await logoutAction();
            window.location.assign(redirectTo);
        });
    }

    /**
     * A full navigation to the same page in the other language, keeping the query string, so
     * `<html lang>` / `dir` flip with the server render instead of mid-hydration.
     */
    function switchLanguage(next: unknown) {
        if (next === locale || (next !== "fa" && next !== "en")) return;
        window.location.assign(`${getPathname({ href: pathname, locale: next })}${window.location.search}`);
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                data-testid="account-menu-trigger"
                aria-label={t("accountMenu", { name: name ?? email })}
                className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-full outline-none transition-colors motion-reduce:transition-none",
                    "hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[popup-open]:bg-accent",
                )}
            >
                <Initials initials={initials} className="size-7 text-xs" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8} className="w-72 max-w-[calc(100vw-1.5rem)] p-1.5">
                <div className="flex items-center gap-3 px-2 pt-1.5 pb-2.5">
                    <Initials initials={initials} className="size-10 text-sm" />
                    <div className="flex min-w-0 flex-col">
                        {name !== null && <span className="truncate font-medium text-sm">{name}</span>}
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
                            <span className="mt-0.5 flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
                                <Store className="size-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{shopName}</span>
                            </span>
                        )}
                    </div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push("/profile")}>
                    <User className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span>{t("profile")}</span>
                </DropdownMenuItem>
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
                    <DropdownMenuGroupLabel className="text-[0.6875rem] normal-case tracking-normal">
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
                <DropdownMenuGroup>
                    <DropdownMenuGroupLabel className="text-[0.6875rem] normal-case tracking-normal">
                        {themeT("label")}
                    </DropdownMenuGroupLabel>
                    <DropdownMenuRadioGroup value={theme} onValueChange={(next) => setTheme(next as ThemePreference)}>
                        {THEMES.map(({ value, icon: Icon }) => (
                            <DropdownMenuRadioItem key={value} value={value}>
                                <span className="flex-1">{themeT(value)}</span>
                                <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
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

/** The initials disc: brand-tinted, the same in the trigger and the menu header. */
function Initials({ initials, className }: { initials: string; className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid shrink-0 place-items-center rounded-full bg-primary/12 font-semibold text-primary ring-1 ring-primary/20 ring-inset",
                className,
            )}
        >
            {initials}
        </span>
    );
}
