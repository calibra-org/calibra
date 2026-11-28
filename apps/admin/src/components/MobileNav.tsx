"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { SidebarNav } from "#/components/Sidebar";
import { Button } from "#/components/ui/button";
import { SheetBody, SheetContent, SheetHeader, SheetRoot, SheetTitle } from "#/components/ui/sheet";
import { Box, Menu } from "#/icons";

/**
 * Below `md` the sidebar rail is hidden, so the topbar shows this menu button instead. It opens the
 * same grouped nav in a start-anchored sheet; activating a link closes the sheet.
 */
export function MobileNav() {
    const t = useTranslations("Topbar");
    const siteT = useTranslations("Site");
    const [open, setOpen] = useState(false);

    return (
        <SheetRoot open={open} onOpenChange={setOpen}>
            <Button
                variant="outline"
                size="icon"
                className="shrink-0 md:hidden"
                aria-label={t("openNavigation")}
                aria-expanded={open}
                onClick={() => setOpen(true)}
            >
                <Menu className="size-4" aria-hidden="true" />
            </Button>
            <SheetContent side="start" size="sm" className="bg-sidebar text-sidebar-foreground">
                <SheetHeader className="border-sidebar-border border-b">
                    <SheetTitle className="flex items-center gap-2 text-base">
                        <span className="grid size-7 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
                            <Box className="size-4" aria-hidden="true" />
                        </span>
                        {siteT("name")}
                    </SheetTitle>
                </SheetHeader>
                <SheetBody className="p-0">
                    <SidebarNav onNavigate={() => setOpen(false)} />
                </SheetBody>
            </SheetContent>
        </SheetRoot>
    );
}
