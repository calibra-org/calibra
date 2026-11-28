"use client";

import { useLocale, useTranslations } from "next-intl";
import { Fragment, useState } from "react";

import { useCommandPalette } from "#/components/command/command-provider";
import { LocaleSwitch } from "#/components/LocaleSwitch";
import { SidebarNav } from "#/components/Sidebar";
import { ThemeToggle } from "#/components/ThemeToggle";
import { IconButton } from "#/components/ui/button";
import { Sheet } from "#/components/ui/sheet";
import { Skeleton } from "#/components/ui/skeleton";
import { UserMenu } from "#/components/UserMenu";
import { ChevronEnd, Menu, Search } from "#/icons";
import { buildCrumbs, type Crumb, crumbEntity, type CrumbEntityName } from "#/lib/breadcrumbs";
import { localizeDigits } from "#/lib/format";
import { Link, usePathname } from "#/lib/i18n/navigation";
import { useModKeyLabel } from "#/lib/platform";
import { useInvoice, useTenant } from "#/lib/queries";
import { cn } from "#/lib/utils";

/** Breadcrumb trail for the current route; a shop or invoice detail crumb shows its name, not its id. */
function useCrumbs(): Crumb[] {
    const nav = useTranslations("Nav");
    const tn = useTranslations("NewShop");
    const ti = useTranslations("Invoices");
    const locale = useLocale();
    const pathname = usePathname();
    const entity = crumbEntity(pathname);
    /** Same query keys as the detail views, so the name comes from the cache the page already filled. */
    const tenant = useTenant(entity?.kind === "tenant" ? entity.id : null);
    const invoice = useInvoice(entity?.kind === "invoice" ? entity.id : null);
    let named: CrumbEntityName | undefined;
    if (entity?.kind === "tenant") named = { name: tenant.data?.name, pending: tenant.isPending };
    else if (entity?.kind === "invoice") {
        /** A draft has no number yet: name it `Draft #4` (localized digits) rather than a bare Latin id. */
        const draft = invoice.data ? ti("draftCrumb", { id: localizeDigits(String(invoice.data.id), locale) }) : undefined;
        named = { name: invoice.data?.number ?? draft, pending: invoice.isPending };
    }
    return buildCrumbs(
        pathname,
        {
            overview: nav("overview"),
            tenants: nav("tenants"),
            newShop: tn("title"),
            plans: nav("plans"),
            billing: nav("billing"),
            settings: nav("settings"),
        },
        named,
    );
}

/**
 * Phone-width navigation: a menu button (below `md`, where the rail is hidden) that opens the rail's
 * route list in a start-docked sheet. The sheet stays mounted so it plays its exit animation.
 */
function MobileNav() {
    const t = useTranslations("Command");
    const site = useTranslations("Site");
    const [open, setOpen] = useState(false);
    return (
        <>
            <IconButton variant="outline" onClick={() => setOpen(true)} aria-label={t("openNav")} className="md:hidden">
                <Menu className="size-4" aria-hidden="true" />
            </IconButton>
            <Sheet open={open} onOpenChange={setOpen} side="start" size="sm" title={site("name")}>
                <SidebarNav pillId="nav-active-drawer" onNavigate={() => setOpen(false)} />
            </Sheet>
        </>
    );
}

/** Console top bar: breadcrumbs (start), a palette-opening search field (center), operator controls (end). Sticky. */
export function Topbar({ name, email }: { name: string; email: string }) {
    const t = useTranslations("Command");
    const palette = useCommandPalette();
    const modKey = useModKeyLabel();
    const crumbs = useCrumbs();

    return (
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-border border-b bg-background/80 px-4 backdrop-blur sm:gap-3 md:px-6">
            <MobileNav />
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm md:shrink-0">
                {crumbs.map((crumb, index) => {
                    /** Below `sm` only the current page's crumb shows; the trail needs the room. */
                    const trail = index < crumbs.length - 1 ? "max-sm:hidden" : undefined;
                    return (
                        <Fragment key={crumb.href ?? `${index}:${crumb.label}`}>
                            {index > 0 ? (
                                <ChevronEnd
                                    className="size-3.5 shrink-0 text-muted-foreground/60 max-sm:hidden"
                                    aria-hidden="true"
                                />
                            ) : null}
                            {crumb.href && trail ? (
                                <Link
                                    href={crumb.href}
                                    className={cn(
                                        "truncate text-muted-foreground transition-colors hover:text-foreground",
                                        trail,
                                    )}
                                >
                                    {crumb.label}
                                </Link>
                            ) : crumb.pending ? (
                                <Skeleton className="h-4 w-24" />
                            ) : (
                                <bdi className={cn("inline-block max-w-64 truncate font-medium text-foreground", trail)}>
                                    {crumb.label}
                                </bdi>
                            )}
                        </Fragment>
                    );
                })}
            </nav>

            <button
                type="button"
                onClick={palette.open}
                className="mx-auto hidden h-9 w-full min-w-0 max-w-md items-center gap-2 rounded-md border border-border/70 bg-background/60 px-3 text-muted-foreground text-sm outline-none transition-colors hover:border-border hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 md:flex"
            >
                <Search className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t("placeholder")}</span>
                <kbd className="ms-auto inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                    {modKey}
                    {modKey === "⌘" ? "" : "+"}K
                </kbd>
            </button>

            <div className="ms-auto flex items-center gap-2 md:ms-0">
                <IconButton variant="outline" onClick={palette.open} aria-label={t("placeholder")} className="md:hidden">
                    <Search className="size-4" aria-hidden="true" />
                </IconButton>
                <ThemeToggle className="max-sm:hidden" />
                <LocaleSwitch className="max-sm:hidden" />
                <UserMenu name={name} email={email} />
            </div>
        </header>
    );
}
