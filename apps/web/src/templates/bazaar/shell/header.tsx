import { Percent } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { routes } from "#/lib/routes";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import { cn } from "../lib/cn";
import { Container } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

import { BrandLink, BrandMark, type ShopBrand } from "./brand";
import { LazyMegaMenu } from "./desktop-lazy";
import { AccountMenu, BackButton, CartLink, HeaderFrame, HeaderNavRow, HomeSwitch, MobileAccountLink } from "./header-parts";
import { SearchOverlay, SearchPanel } from "./search";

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
 *
 * It is the same for every shopper of the shop (cached with the page shell): the account button,
 * the cart badge and the account menu read the session from the query cache, and the two deliver-to
 * controls are holes the layout passes in (`deliverTo`: the desktop chip, `deliverToLine`: the phone
 * line under the home search).
 */
export function Header({
    brand,
    tree,
    deliverTo,
    deliverToLine,
}: {
    brand: ShopBrand;
    tree: CategoryNode[];
    deliverTo: ReactNode;
    deliverToLine: ReactNode;
}) {
    const t = useTranslations("bazaar.shell");
    return (
        <HeaderFrame>
            <div data-shell="mobile-header" className="lg:hidden">
                <HomeSwitch
                    home={
                        <div data-shell="home-header" className="flex flex-col gap-1 px-4 pt-2 pb-1.5">
                            <div className="flex items-center gap-2">
                                <SearchOverlay
                                    tree={tree}
                                    variant="home"
                                    brandSlot={<BrandMark brand={brand} size="sm" className="max-w-32" />}
                                />
                                <MobileAccountLink />
                            </div>
                            {deliverToLine}
                        </div>
                    }
                    inner={
                        <div className="flex items-center gap-1 px-2 py-2">
                            <BackButton />
                            <SearchOverlay tree={tree} variant="compact" />
                            <CartLink hideOnCart />
                        </div>
                    }
                />
            </div>

            <div className="hidden bg-surface lg:block">
                <Container className="flex h-16 items-center gap-6">
                    <BrandLink brand={brand} />
                    <SearchPanel tree={tree} className="flex-1" />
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
                            <ShopLink href={routes.deals.generate()} prefetch="eager" className={navLink}>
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
                    {deliverTo}
                </Container>
            </HeaderNavRow>
        </HeaderFrame>
    );
}
