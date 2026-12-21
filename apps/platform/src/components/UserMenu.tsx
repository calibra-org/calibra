"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { useLocaleSwitch } from "#/components/LocaleSwitch";
import { type Theme, THEME_OPTIONS, useThemePreference } from "#/components/ThemeToggle";
import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { User, Languages, LogOut } from "#/icons";
import { logoutAction } from "#/lib/auth-actions";
import { Link } from "#/lib/i18n/navigation";
import { useMe } from "#/lib/queries/me";
import { routes } from "#/lib/routes";

/**
 * Top-bar account menu — the same 36px outline control as the admin top bar (square initials chip +
 * name), so the theme / locale / account controls read as one row. Built on the panel-kit
 * `DropdownMenu`, which is non-modal, so opening it never locks document scroll. Sign-out clears the
 * session server-side then navigates client-side. Below `sm` the top bar hides its theme and locale
 * buttons, so this menu folds both choices in (the extra items are `sm:hidden`).
 */
export function UserMenu({ name, email }: { name: string; email: string }) {
    const t = useTranslations("Nav");
    const tt = useTranslations("Theme");
    const { theme, select } = useThemePreference();
    const localeSwitch = useLocaleSwitch();
    const [signingOut, startSignOut] = useTransition();
    const photo = useMe().data?.avatar ?? null;
    const initials = name
        .split(/\s+/)
        .map((w) => w[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase();

    function signOut() {
        startSignOut(async () => {
            const { redirectTo } = await logoutAction();
            window.location.assign(redirectTo);
        });
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={(props) => (
                    <button
                        {...props}
                        type="button"
                        className="flex h-9 items-center gap-2 rounded-md border border-input bg-field ps-1 pe-1 shadow-xs outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring data-[popup-open]:bg-accent sm:pe-3"
                    >
                        <Avatar aria-hidden="true" className="size-7 rounded-[calc(var(--radius)-4px)]">
                            {photo ? <AvatarImage src={photo.small} alt="" className="object-cover" /> : null}
                            <AvatarFallback className="rounded-[calc(var(--radius)-4px)] bg-avatar font-semibold text-avatar-foreground text-xs">
                                {initials || "O"}
                            </AvatarFallback>
                        </Avatar>
                        <bdi className="hidden max-w-40 truncate text-sm sm:inline">{name}</bdi>
                    </button>
                )}
            />
            <DropdownMenuContent align="end" sideOffset={8}>
                <DropdownMenuLabel>{t("account")}</DropdownMenuLabel>
                <div className="px-2.5 pb-1.5">
                    <bdi className="block font-medium text-sm">{name}</bdi>
                    <bdi dir="ltr" className="block truncate text-start text-muted-foreground text-xs">
                        {email}
                    </bdi>
                </div>
                <DropdownMenuItem render={<Link href={routes.profile.generate()} />}>
                    <User className="size-4" aria-hidden="true" />
                    <span>{t("profile")}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <div className="sm:hidden">
                    <DropdownMenuRadioGroup value={theme} onValueChange={(next: string) => select(next as Theme)}>
                        {THEME_OPTIONS.map(({ value, icon: Icon }) => (
                            <DropdownMenuRadioItem key={value} value={value}>
                                <Icon className="size-4" aria-hidden="true" />
                                {tt(value)}
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                    <DropdownMenuItem onClick={() => window.location.assign(localeSwitch.href)}>
                        <Languages className="size-4" aria-hidden="true" />
                        <span>{localeSwitch.label}</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                </div>
                <DropdownMenuItem variant="danger" onClick={signOut} disabled={signingOut}>
                    <LogOut className="size-4" data-rtl-flip aria-hidden="true" />
                    <span>{t("signOut")}</span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
