"use client";

import { useTranslations } from "next-intl";
import { Fragment } from "react";

import { useCommandPalette } from "#/components/command/command-provider";
import { LocaleSwitch } from "#/components/LocaleSwitch";
import { ThemeToggle } from "#/components/ThemeToggle";
import { IconButton } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { UserMenu } from "#/components/UserMenu";
import { ChevronEnd, Search } from "#/icons";
import { buildCrumbs, type Crumb, crumbEntity, type CrumbEntityName } from "#/lib/breadcrumbs";
import { Link, usePathname } from "#/lib/i18n/navigation";
import { useModKeyLabel } from "#/lib/platform";
import { useInvoice, useTenant } from "#/lib/queries";

/** Breadcrumb trail for the current route; a shop or invoice detail crumb shows its name, not its id. */
function useCrumbs(): Crumb[] {
    const nav = useTranslations("Nav");
    const tn = useTranslations("NewShop");
    const pathname = usePathname();
    const entity = crumbEntity(pathname);
    /** Same query keys as the detail views, so the name comes from the cache the page already filled. */
    const tenant = useTenant(entity?.kind === "tenant" ? entity.id : null);
    const invoice = useInvoice(entity?.kind === "invoice" ? entity.id : null);
    let named: CrumbEntityName | undefined;
    if (entity?.kind === "tenant") named = { name: tenant.data?.name, pending: tenant.isPending };
    else if (entity?.kind === "invoice") named = { name: invoice.data?.number, pending: invoice.isPending };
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

/** Console top bar: breadcrumbs (start), a palette-opening search field (center), operator controls (end). Sticky. */
export function Topbar({ name, email }: { name: string; email: string }) {
    const t = useTranslations("Command");
    const palette = useCommandPalette();
    const modKey = useModKeyLabel();
    const crumbs = useCrumbs();

    return (
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-border border-b bg-background/80 px-6 backdrop-blur">
            <nav aria-label="Breadcrumb" className="flex shrink-0 items-center gap-1.5 text-sm">
                {crumbs.map((crumb, index) => (
                    <Fragment key={crumb.href ?? `${index}:${crumb.label}`}>
                        {index > 0 ? (
                            <ChevronEnd className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                        ) : null}
                        {crumb.href && index < crumbs.length - 1 ? (
                            <Link
                                href={crumb.href}
                                className="truncate text-muted-foreground transition-colors hover:text-foreground"
                            >
                                {crumb.label}
                            </Link>
                        ) : crumb.pending ? (
                            <Skeleton className="h-4 w-24" />
                        ) : (
                            <bdi className="inline-block max-w-64 truncate font-medium text-foreground">{crumb.label}</bdi>
                        )}
                    </Fragment>
                ))}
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
                <ThemeToggle />
                <LocaleSwitch />
                <UserMenu name={name} email={email} />
            </div>
        </header>
    );
}
