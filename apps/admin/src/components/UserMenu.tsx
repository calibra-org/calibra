"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { LogOut, User } from "#/icons";
import { logoutAction } from "#/lib/auth-actions";
import { useRouter } from "#/lib/i18n/navigation";

interface UserMenuProps {
    displayName: string;
    email: string;
}

export function UserMenu({ displayName, email }: UserMenuProps) {
    const topbar = useTranslations("Topbar");
    const [signingOut, startSignOut] = useTransition();
    const router = useRouter();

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

    const initials = displayName
        .split(/\s+/)
        .map((word) => word[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase();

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
                            {initials || "A"}
                        </span>
                        <span className="hidden text-sm sm:inline">{displayName}</span>
                    </button>
                )}
            />
            <DropdownMenuContent align="end" sideOffset={8} className="min-w-56">
                <DropdownMenuLabel>{topbar("account")}</DropdownMenuLabel>
                <div className="px-2.5 pb-1.5">
                    <div className="font-medium text-sm">{displayName}</div>
                    <div className="truncate text-muted-foreground text-xs">{email}</div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push("/profile")}>
                    <User className="size-4" aria-hidden="true" />
                    <span>{topbar("profile")}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <button
                    type="button"
                    onClick={signOut}
                    disabled={signingOut}
                    className="flex w-full cursor-pointer select-none items-center gap-2 rounded-sm px-2.5 py-1.5 text-start text-danger outline-none hover:bg-accent hover:text-danger focus-visible:bg-accent disabled:opacity-60"
                >
                    <LogOut className="size-4" aria-hidden="true" />
                    <span>{topbar("signOut")}</span>
                </button>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
