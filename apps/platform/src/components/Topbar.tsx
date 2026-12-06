"use client";
/* oxlint-disable raayti/sheets-through-registry -- the mobile nav drawer is chrome, not a record or a sub-task: it never belongs in the URL */

import { useLocale, useTranslations } from "next-intl";
import { Fragment, useState } from "react";

import { useCommandPalette } from "#/components/command/command-provider";
import { LocaleSwitch } from "#/components/LocaleSwitch";
import { SidebarBrand, SidebarNav } from "#/components/Sidebar";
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
            leads: nav("leads"),
            accounts: nav("accounts"),
            plans: nav("plans"),
            billing: nav("billing"),
            settings: nav("settings"),
            infrastructure: nav("infrastructure"),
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
    const [open, setOpen] = useState(false);
    return (
        <>
            <IconButton variant="outline" onClick={() => setOpen(true)} aria-label={t("openNav")} className="md:hidden">
                <Menu className="size-4" aria-hidden="true" />
            </IconButton>
            <Sheet open={open} onOpenChange={setOpen} side="start" size="sm" title={<SidebarBrand />}>
                {/** No inline padding of its own: the active pill lines up with the brand block above it. */}
                <SidebarNav pillId="nav-active-drawer" className="px-0" onNavigate={() => setOpen(false)} />
            </Sheet>
        </>
    );
}

/**
 * Console top bar: breadcrumbs (start), a palette-opening search field (center), operator controls (end). Sticky.
 * From `lg` it is a three-track grid, so the search keeps one position whatever the breadcrumb length; the
 * breadcrumb track truncates instead of pushing it.
 */
export function Topbar({ name, email }: { name: string; email: string }) {
    const t = useTranslations("Command");
    const palette = useCommandPalette();
    const modKey = useModKeyLabel();
    const crumbs = useCrumbs();

    return (
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-border border-b bg-background/80 px-4 backdrop-blur sm:gap-3 lg:grid lg:grid-cols-[minmax(11rem,1fr)_minmax(0,28rem)_minmax(max-content,1fr)] md:px-6">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                <MobileNav />
                <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
                    {crumbs.map((crumb, index) => {
                        /**
                         * Below `sm` only the current page's crumb shows; the trail needs the room. Below `xl` a
                         * three-level trail also drops its root crumb, and the trail shrinks before the current page.
                         */
                        const root = index === 0 && crumbs.length > 2;
                        const trail =
                            index < crumbs.length - 1 ? cn("max-sm:hidden shrink-[4]", root && "max-xl:hidden") : undefined;
                        return (
                            <Fragment key={crumb.href ?? `${index}:${crumb.label}`}>
                                {index > 0 ? (
                                    <ChevronEnd
                                        className={cn(
                                            "size-3.5 shrink-0 text-faint max-sm:hidden",
                                            index === 1 && crumbs.length > 2 && "max-xl:hidden",
                                        )}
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
            </div>

            <button
                type="button"
                onClick={palette.open}
                title={t("placeholder")}
                className="hidden h-9 w-full min-w-0 items-center gap-2 rounded-md border border-border-subtle bg-field px-3 text-muted-foreground text-sm outline-none transition-colors hover:border-border hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:flex"
            >
                <Search className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t("placeholder")}</span>
                <kbd className="ms-auto inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                    {modKey}
                    {modKey === "⌘" ? "" : "+"}K
                </kbd>
            </button>

            <div className="ms-auto flex items-center gap-2 lg:ms-0 lg:justify-self-end">
                <IconButton variant="outline" onClick={palette.open} aria-label={t("placeholder")} className="lg:hidden">
                    <Search className="size-4" aria-hidden="true" />
                </IconButton>
                <ThemeToggle className="max-sm:hidden" />
                <LocaleSwitch className="max-sm:hidden" />
                <UserMenu name={name} email={email} />
            </div>
        </header>
    );
}
