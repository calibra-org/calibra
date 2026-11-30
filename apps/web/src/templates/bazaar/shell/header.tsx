import { Percent, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";

import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import { cn } from "../lib/cn";
import { IconLink } from "../ui/button";
import { Container } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

import { BrandLink, BrandMark, type ShopBrand } from "./brand";
import { DeliverTo, type DeliverToData } from "./deliver-to";
import { LazyMegaMenu } from "./desktop-lazy";
import { AccountMenu, BackButton, CartLink, HeaderFrame, HeaderNavRow, HomeSwitch } from "./header-parts";
import { SearchOverlay, SearchPanel } from "./search";
import type { SearchBrand } from "./use-search-controller";

/** How many root categories the desktop nav row lists as quick links after the mega menu trigger. */
const NAV_LINKS = 5;

const navLink = cn(
    "relative flex h-11 items-center gap-1.5 px-1 text-body-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground",
    FOCUS_RING,
);

/**
 * The bazaar header.
 *
 * - **Mobile, home:** a full-width search pill with the shop mark inside + account, then the
 *   "deliver to" line. **Mobile, inner pages:** back, a compact search pill, cart. Pages can hide
 *   it (`<ShellHide parts={["mobile-header"]}/>`) to render their own toolbar (the PDP).
 * - **Desktop:** main row (logo, the wide search with its dropdown panel, account menu, cart) and a
 *   nav row (the category mega menu, quick links to top categories and deals, deliver-to) that
 *   tucks away while scrolling down.
 */
export function Header({
    brand,
    tree,
    brands,
    deliverTo,
    signedIn,
}: {
    brand: ShopBrand;
    tree: CategoryNode[];
    /** The shop's brands, for the search's brand suggestions. */
    brands?: SearchBrand[];
    deliverTo: DeliverToData;
    signedIn: boolean;
}) {
    const t = useTranslations("bazaar.shell");
    return (
        <HeaderFrame>
            <div data-shell="mobile-header" className="lg:hidden">
                <HomeSwitch
                    home={
                        <div className="flex flex-col gap-1 px-4 pt-2 pb-1.5">
                            <div className="flex items-center gap-2">
                                <SearchOverlay
                                    tree={tree}
                                    brands={brands}
                                    variant="home"
                                    brandSlot={<BrandMark brand={brand} size="sm" className="max-w-32" />}
                                />
                                <IconLink
                                    href={signedIn ? "/account" : "/login"}
                                    label={signedIn ? t("nav.account") : t("signIn")}
                                    size="lg"
                                >
                                    <UserRound aria-hidden="true" className="size-6" />
                                </IconLink>
                            </div>
                            <DeliverTo data={deliverTo} variant="line" />
                        </div>
                    }
                    inner={
                        <div className="flex items-center gap-1 px-2 py-2">
                            <BackButton />
                            <SearchOverlay tree={tree} brands={brands} variant="compact" />
                            <CartLink hideOnCart />
                        </div>
                    }
                />
            </div>

            <div className="hidden bg-surface lg:block">
                <Container className="flex h-16 items-center gap-6">
                    <BrandLink brand={brand} />
                    <SearchPanel tree={tree} brands={brands} className="flex-1" />
                    <div className="ms-auto flex items-center gap-2">
                        <AccountMenu />
                        <span aria-hidden="true" className="h-6 w-px bg-divider" />
                        <CartLink />
                    </div>
                </Container>
            </div>

            <HeaderNavRow>
                <Container as="nav" className="flex h-11 items-center gap-5">
                    <span className="sr-only">{t("mainNav")}</span>
                    <LazyMegaMenu tree={tree} />
                    <span aria-hidden="true" className="h-5 w-px bg-divider" />
                    <ul className="flex min-w-0 items-center gap-5 overflow-hidden">
                        <li>
                            <ShopLink href="/deals" prefetch="eager" className={navLink}>
                                <Percent aria-hidden="true" className="size-4" />
                                {t("deals")}
                            </ShopLink>
                        </li>
                        {tree.slice(0, NAV_LINKS).map((node) => (
                            <li key={node.id}>
                                <ShopLink href={node.href} className={navLink}>
                                    {node.name}
                                </ShopLink>
                            </li>
                        ))}
                    </ul>
                    <DeliverTo data={deliverTo} className="ms-auto max-w-72 shrink-0" />
                </Container>
            </HeaderNavRow>
        </HeaderFrame>
    );
}
