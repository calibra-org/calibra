"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { SidebarBrand, SidebarFooterNav, SidebarNav } from "#/components/Sidebar";
import { IconButton } from "#/components/ui/button";
import { SheetBody, SheetContent, SheetHeader, SheetRoot, SheetTitle } from "#/components/ui/sheet";
import { Menu } from "#/icons";

/**
 * Below `md` the sidebar rail is hidden, so the topbar shows this menu button instead. It opens the
 * same grouped nav in a start-anchored sheet; activating a link closes the sheet.
 */
export function MobileNav() {
    const t = useTranslations("Topbar");
    const [open, setOpen] = useState(false);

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
                <SheetHeader className="border-sidebar-border border-b">
                    <SheetTitle>
                        <SidebarBrand />
                    </SheetTitle>
                </SheetHeader>
                <SheetBody className="p-0">
                    <SidebarNav onNavigate={() => setOpen(false)} />
                    <SidebarFooterNav onNavigate={() => setOpen(false)} />
                </SheetBody>
            </SheetContent>
        </SheetRoot>
    );
}
