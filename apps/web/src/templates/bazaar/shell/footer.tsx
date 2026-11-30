import { BadgeCheck, CreditCard, Headset, RotateCcw, Truck, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Suspense } from "react";

import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import { cn } from "../lib/cn";
import { Container } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

import { BrandMark, type ShopBrand } from "./brand";
import { BackToTop, FooterAccordion } from "./footer-parts";
import { LocaleSwitch } from "./locale-switch";

/** The five shop-neutral promises of the trust row. */
const TRUST: { key: string; icon: LucideIcon }[] = [
    { key: "fastDelivery", icon: Truck },
    { key: "securePayment", icon: CreditCard },
    { key: "returns", icon: RotateCcw },
    { key: "support", icon: Headset },
    { key: "original", icon: BadgeCheck },
];

/**
 * A row (or grid) of the shop's trust promises — icon + one line each. Shop-neutral copy from
 * `bazaar.shell.trust.*`; used by the footer and the product page.
 */
export function TrustBadges({ layout = "row", className }: { layout?: "row" | "grid"; className?: string }) {
    const t = useTranslations("bazaar.shell.trust");
    return (
        <ul className={cn(layout === "row" ? "grid grid-cols-3 gap-y-5 sm:grid-cols-5" : "grid grid-cols-2 gap-3", className)}>
            {TRUST.map(({ key, icon: Icon }) => (
                <li key={key} className="flex flex-col items-center gap-2 text-center">
                    <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent-ink">
                        <Icon aria-hidden="true" strokeWidth={1.6} className="size-6" />
                    </span>
                    <span className="text-body-sm font-medium text-muted-foreground">{t(key)}</span>
                </li>
            ))}
        </ul>
    );
}

export interface FooterLinkGroup {
    title: string;
    links: { label: string; href: string }[];
}

/**
 * The bazaar footer: the shop mark with "back to top", the trust row, link columns (top categories,
 * the shopper's account, shopping help — all existing routes), and the shop name/tagline line.
 * Link groups are columns on desktop and accordions on phones. No contact block (no API for it).
 */
export function Footer({ brand, tree }: { brand: ShopBrand; tree: CategoryNode[] }) {
    const t = useTranslations("bazaar.shell.footer");
    const tn = useTranslations("accountNav");
    const groups: FooterLinkGroup[] = [
        { title: t("categories"), links: tree.slice(0, 6).map((node) => ({ label: node.name, href: node.href })) },
        {
            title: t("account"),
            links: [
                { label: tn("orders"), href: "/account/orders" },
                { label: tn("lists"), href: "/account/lists" },
                { label: tn("addresses"), href: "/account/addresses" },
                { label: tn("returns"), href: "/account/returns" },
            ],
        },
        {
            title: t("shopping"),
            links: [
                { label: t("allProducts"), href: "/products" },
                { label: t("deals"), href: "/deals" },
                { label: t("cart"), href: "/cart" },
                { label: t("allCategories"), href: "/categories" },
            ],
        },
    ].filter((group) => group.links.length > 0);

    return (
        <footer data-shell="footer" className="mt-10 border-t border-divider bg-surface pb-bottom-nav lg:pb-0">
            <Container className="flex flex-col gap-8 py-8">
                <div className="flex items-center justify-between gap-4">
                    <BrandMark brand={brand} />
                    <BackToTop />
                </div>
                <TrustBadges />
                <div className="lg:hidden">
                    <FooterAccordion groups={groups} />
                </div>
                <div className="hidden grid-cols-4 gap-8 lg:grid">
                    {groups.map((group) => (
                        <nav key={group.title} aria-label={group.title}>
                            <h2 className="mb-3 text-title-sm font-bold text-foreground">{group.title}</h2>
                            <ul className="flex flex-col gap-2.5">
                                {group.links.map((link) => (
                                    <li key={link.href}>
                                        <ShopLink
                                            href={link.href}
                                            className={cn(
                                                "rounded-control text-body text-muted-foreground hover:text-accent-ink",
                                                FOCUS_RING,
                                            )}
                                        >
                                            {link.label}
                                        </ShopLink>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    ))}
                </div>
                {brand.tagline ? (
                    <section className="flex flex-col gap-1 border-t border-divider pt-6">
                        <h2 className="text-body font-bold text-foreground">{brand.name}</h2>
                        <p className="text-body-sm text-muted-foreground">{brand.tagline}</p>
                    </section>
                ) : null}
            </Container>
            <Container>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider py-3">
                    <p className="text-caption text-muted-foreground">{t("rights", { name: brand.name })}</p>
                    <Suspense fallback={null}>
                        <LocaleSwitch />
                    </Suspense>
                </div>
            </Container>
        </footer>
    );
}
