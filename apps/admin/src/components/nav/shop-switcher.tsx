"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuGroupLabel,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { toast } from "#/components/ui/toast";
import { Check, ChevronsUpDown, LayoutGrid, Mail, Plus } from "#/icons";
import { chooseShopAction } from "#/lib/auth-actions";
import { AccountLink, crossShopHref, usePathname } from "#/lib/i18n/navigation";
import { carryPath } from "#/lib/i18n/shop-paths";
import { accountRoutes } from "#/lib/routes";
import { useShop } from "#/lib/shop/shop-context";
import { isAvailableShopStatus } from "#/lib/shop/shop-status";
import { cn } from "#/lib/utils";

/** First letters of the first two words, for a shop without a logo. */
function initials(name: string): string {
    return name
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => [...word][0] ?? "")
        .join("");
}

function ShopMark({ name, logo, className }: { name: string; logo: string | null; className?: string }) {
    if (logo) {
        return (
            // oxlint-disable-next-line nextjs/no-img-element -- the shop's own logo from the media bucket; next/image remote patterns differ per environment
            <img
                src={logo}
                alt=""
                className={cn("shrink-0 rounded-md border border-sidebar-border bg-card object-contain", className)}
            />
        );
    }
    return (
        <span
            aria-hidden="true"
            className={cn(
                "grid shrink-0 place-items-center rounded-md bg-sidebar-primary font-semibold text-sidebar-primary-foreground text-micro",
                className,
            )}
        >
            {initials(name)}
        </span>
    );
}

/**
 * The sidebar head (`docs/multi-workspace.md` §2.1.2): the shop on screen, and a menu of the
 * account's other shops, "All shops" and "Create shop" (off at the cap, with the reason). Choosing a
 * shop writes the last-shop hint, then does a **full navigation** to the same page in that shop when
 * it is a static page (`carryPath`), else its dashboard: nothing of this shop's React tree, query
 * cache, IndexedDB store or SSE stream survives the switch. A console impersonation shows the shop
 * name only (it is pinned to this shop).
 */
export function ShopSwitcher() {
    const t = useTranslations("ShopSwitcher");
    const { shop, shopName, memberships, impersonatedBy, shopsMeter, pendingInvitations } = useShop();
    const locale = useLocale();
    const pathname = usePathname();
    const [pending, startSwitch] = useTransition();
    const [target, setTarget] = useState<string | null>(null);
    const current = memberships.find((m) => m.shop.slug === shop);
    const logo = current?.shop.logo ?? null;

    if (impersonatedBy !== null) {
        return (
            <div className="flex min-w-0 items-center gap-2" data-testid="shop-switcher">
                <ShopMark name={shopName} logo={logo} className="size-6" />
                <span className="truncate font-semibold text-foreground text-ui">{shopName}</span>
            </div>
        );
    }

    const atCap = shopsMeter.max > 0 && shopsMeter.used >= shopsMeter.max;

    const choose = (slug: string) => {
        if (slug === shop) return;
        setTarget(slug);
        startSwitch(async () => {
            const { ok } = await chooseShopAction(slug);
            if (!ok) {
                setTarget(null);
                toast.add({ title: t("switchFailed"), timeout: 4000, data: { tone: "error" } });
                return;
            }
            window.location.assign(crossShopHref(slug, carryPath(pathname), locale));
        });
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                data-testid="shop-switcher"
                aria-label={t("label", { shop: shopName })}
                className="-mx-1.5 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-start outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-sidebar-accent"
            >
                <ShopMark name={shopName} logo={logo} className="size-6" />
                <span className="min-w-0 flex-1 truncate font-semibold text-foreground text-ui">{shopName}</span>
                <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuGroup>
                    <DropdownMenuGroupLabel>{t("shops")}</DropdownMenuGroupLabel>
                    {memberships.map((membership) => {
                        const available = isAvailableShopStatus(membership.shop.status);
                        const active = membership.shop.slug === shop;
                        return (
                            <DropdownMenuItem
                                key={membership.membership_id}
                                disabled={!available || pending}
                                onClick={() => choose(membership.shop.slug)}
                                data-testid={`shop-switcher-item-${membership.shop.slug}`}
                            >
                                <ShopMark name={membership.shop.name} logo={membership.shop.logo} className="size-5" />
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate">{membership.shop.name}</span>
                                    {!available && <span className="text-meta text-muted-foreground">{t("unavailable")}</span>}
                                </span>
                                {active && <Check className="size-4 text-link" aria-label={t("current")} />}
                                {target === membership.shop.slug && pending && (
                                    <span className="text-meta text-muted-foreground">{t("opening")}</span>
                                )}
                            </DropdownMenuItem>
                        );
                    })}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem render={<AccountLink href={accountRoutes.shops.generate()} />}>
                    <LayoutGrid aria-hidden="true" />
                    <span className="flex-1">{t("allShops")}</span>
                    {pendingInvitations > 0 && (
                        <span className="flex items-center gap-1 text-meta text-muted-foreground">
                            <Mail className="size-3.5" aria-hidden="true" />
                            {t("invitations", { count: pendingInvitations })}
                        </span>
                    )}
                </DropdownMenuItem>
                {atCap ? (
                    <DropdownMenuItem disabled>
                        <Plus aria-hidden="true" />
                        <span className="flex flex-col">
                            <span>{t("create")}</span>
                            <span className="text-meta text-muted-foreground">{t("capReached", { max: shopsMeter.max })}</span>
                        </span>
                    </DropdownMenuItem>
                ) : (
                    <DropdownMenuItem render={<AccountLink href={accountRoutes.shopsNew.generate()} />}>
                        <Plus aria-hidden="true" />
                        {t("create")}
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
