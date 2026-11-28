"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { LogOut } from "#/icons";
import { logoutAction } from "#/lib/auth-actions";

/**
 * Topbar account menu. Sign-out clears the session server-side then navigates client-side. Built
 * on the panel-kit `DropdownMenu`, which is non-modal, so opening it never locks document scroll
 * (no scrollbar flicker or layout shift in the viewport-pinned shell).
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
                        className="flex items-center gap-2 rounded-full bg-accent/60 py-1 ps-1 pe-3 outline-none transition hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/40"
                    >
                        <span className="grid size-7 place-items-center rounded-full bg-primary font-semibold text-primary-foreground text-xs">
                            {initials || "O"}
                        </span>
                        <span className="hidden text-sm sm:inline">{name}</span>
                    </button>
                )}
            />
            <DropdownMenuContent sideOffset={8} align="end" className="min-w-56">
                <div className="px-2.5 py-1.5">
                    <div className="font-medium">{name}</div>
                    <div className="truncate text-muted-foreground text-xs">{email}</div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="danger" onClick={signOut} disabled={signingOut}>
                    <LogOut className="size-4" aria-hidden="true" />
                    <span>{t("signOut")}</span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
