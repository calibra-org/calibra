"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { LogOut } from "#/icons";
import { logoutAction } from "#/lib/auth-actions";

/**
 * Top-bar account menu — the same 36px outline control as the admin top bar (square initials chip +
 * name), so the theme / locale / account controls read as one row. Sign-out clears the session
 * server-side then navigates client-side.
 */
export function UserMenu({ name, email }: { name: string; email: string }) {
    const t = useTranslations("Nav");
    const [signingOut, startSignOut] = useTransition();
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
                        className="flex h-9 items-center gap-2 rounded-md border border-input bg-background ps-1 pe-1 shadow-xs outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[popup-open]:bg-accent sm:pe-3"
                    >
                        <span className="grid size-7 place-items-center rounded-[calc(var(--radius)-4px)] bg-primary font-semibold text-primary-foreground text-xs">
                            {initials || "O"}
                        </span>
                        <bdi className="hidden max-w-40 truncate text-sm sm:inline">{name}</bdi>
                    </button>
                )}
            />
            <DropdownMenuContent align="end" sideOffset={8} className="min-w-56">
                <DropdownMenuLabel>{t("account")}</DropdownMenuLabel>
                <div className="px-2.5 pb-1.5">
                    <bdi className="block font-medium text-sm">{name}</bdi>
                    <bdi dir="ltr" className="block truncate text-start text-muted-foreground text-xs">
                        {email}
                    </bdi>
                </div>
                <DropdownMenuSeparator />
                <button
                    type="button"
                    onClick={signOut}
                    disabled={signingOut}
                    className="flex w-full cursor-pointer select-none items-center gap-2 rounded-sm px-2.5 py-1.5 text-start text-danger text-sm outline-none hover:bg-accent hover:text-danger focus-visible:bg-accent disabled:opacity-60"
                >
                    <LogOut className="size-4" data-rtl-flip aria-hidden="true" />
                    <span>{t("signOut")}</span>
                </button>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
