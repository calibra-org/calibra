"use client";

import { cn } from "@calibra/shared";
import { Download, LayoutDashboard, LogOut, MapPin, Package } from "lucide-react";
import { useTranslations } from "next-intl";

import { logout } from "#/actions/auth";
import { Link, usePathname } from "#/lib/i18n/navigation";

/** Account section navigation (sidebar on desktop, scrollable pills on phones) + sign out. */
export function AccountNav() {
    const t = useTranslations("account");
    const tc = useTranslations("common");
    const pathname = usePathname();
    const items = [
        { href: "/account", label: t("overview"), icon: LayoutDashboard, active: pathname === "/account" },
        { href: "/account/orders", label: t("orders"), icon: Package, active: pathname.startsWith("/account/orders") },
        { href: "/account/addresses", label: t("addresses"), icon: MapPin, active: pathname.startsWith("/account/addresses") },
        { href: "/account/downloads", label: t("downloads"), icon: Download, active: pathname.startsWith("/account/downloads") },
    ];
    return (
        <nav
            aria-label={t("title")}
            className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible [scrollbar-width:none]"
        >
            {items.map(({ href, label, icon: Icon, active }) => (
                <Link
                    key={href}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                        "flex shrink-0 items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold transition",
                        active
                            ? "bg-accent text-accent-foreground"
                            : "bg-surface text-foreground hover:bg-muted lg:bg-transparent",
                    )}
                >
                    <Icon aria-hidden="true" className="size-4.5" />
                    {label}
                </Link>
            ))}
            <form action={logout} className="shrink-0 lg:mt-4 lg:border-t lg:border-border lg:pt-4">
                <button
                    type="submit"
                    className="flex w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold text-danger transition hover:bg-danger-soft"
                >
                    <LogOut aria-hidden="true" className="size-4.5" />
                    {tc("logout")}
                </button>
            </form>
        </nav>
    );
}
