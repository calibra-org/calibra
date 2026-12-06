"use client";
/* oxlint-disable raayti/sheets-through-registry -- the mobile nav drawer is chrome, not a record or a sub-task: it never belongs in the URL */

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ShopSwitcher } from "#/components/nav/shop-switcher";
import { SidebarFooterNav, SidebarNav } from "#/components/Sidebar";
import { IconButton } from "#/components/ui/button";
import { SheetBody, SheetContent, SheetHeader, SheetRoot, SheetTitle } from "#/components/ui/sheet";
import { Menu } from "#/icons";

/**
 * Below `md` the sidebar is hidden, so the top bar shows this menu button instead (spec §6.11.7). It
 * opens the same tree, group state and counts in a start-anchored drawer on the sidebar plane, with
 * Settings pinned to the drawer's foot and the active item scrolled into view. A link closes the
 * drawer; a group toggle does not.
 */
export function MobileNav() {
    const t = useTranslations("Topbar");
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);

    return (
        <SheetRoot open={open} onOpenChange={setOpen}>
            <IconButton
                variant="ghost"
                size="sm"
                className="shrink-0 md:hidden"
                aria-label={t("openNavigation")}
                aria-expanded={open}
                onClick={() => setOpen(true)}
            >
                <Menu className="size-4" aria-hidden="true" />
            </IconButton>
            <SheetContent side="start" size="sm" className="bg-sidebar text-sidebar-foreground">
                <SheetHeader className="min-h-11 border-sidebar-border px-3 py-2">
                    <SheetTitle className="flex min-w-0 flex-1">
                        <ShopSwitcher />
                    </SheetTitle>
                </SheetHeader>
                <SheetBody className="p-0">
                    <SidebarNav onNavigate={close} revealActive />
                </SheetBody>
                <SidebarFooterNav onNavigate={close} />
            </SheetContent>
        </SheetRoot>
    );
}
