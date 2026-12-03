import {
    Award,
    BadgePercent,
    Flame,
    Heart,
    LayoutGrid,
    Package,
    PackageSearch,
    Sparkles,
    Tags,
    Trophy,
    type LucideIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import { formatNumber } from "#/lib/format";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { BrandTileData } from "../lib/brands";
import type { CategoryNode } from "../lib/category-tree";
import {
    type CategoryProducts,
    type PromoBanner,
    STRIP_STYLES,
    type StripStyle,
    categoryTileImage,
    onSaleFirst,
    visibleShortcuts,
} from "../lib/home";
import { productHref, saleDiscount } from "../lib/product";
import { chunk } from "../lib/rail";
import { BrandTile } from "../product/brand-tile";
import { DiscountBadge } from "../product/price-block";
import { ProductCard } from "../product/product-card";
import { ProductImage } from "../product/product-image";
import type { TitleAttrs } from "../product/product-rail";
import { CategoryIcon } from "../ui/category-icon";
import { ChevronForward, SectionHeader } from "../ui/layout";
import { Rail } from "../ui/rail";
import { FOCUS_RING, buttonClasses } from "../ui/styles";

/**
 * The home page's sections. Server components over plain data (loaded by the page); each renders
 * nothing when its data is empty, so a small shop gets a shorter page instead of empty boxes.
 */

/** The one-line call-to-action bar under the hero: how many products are on sale now → `/deals`. */
export function PromoStrip({ dealCount, look = STRIP_STYLES.deal }: { dealCount: number | null; look?: StripStyle }) {
    const t = useTranslations("bazaar.home.promo");
    const locale = useLocale();
    if (dealCount === 0) return null;
    return (
        <ShopLink
            href={routes.deals.generate()}
            className={cn("group flex h-11 items-center gap-3 rounded-pill ps-4 pe-2 lg:h-12", look.bar, FOCUS_RING)}
        >
            <BadgePercent aria-hidden="true" className="size-5 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-body-sm font-bold lg:text-body">
                {dealCount ? t("deals", { formatted: formatNumber(dealCount, locale) }) : t("dealsGeneric")}
            </span>
            <span
                className={cn(
                    "inline-flex h-7 shrink-0 items-center gap-0.5 rounded-pill px-3 text-body-sm font-bold transition-colors",
                    look.pill,
                )}
            >
                {t("cta")}
                <ChevronForward className="size-3.5" />
            </span>
        </ShopLink>
    );
}

interface Shortcut {
    key: "deals" | "bestSellers" | "newest" | "featured" | "brands" | "categories" | "orders" | "lists";
    href: string;
    icon: LucideIcon;
    /** Soft fill + ink pair, so the row reads as distinct destinations. */
    tone: string;
}

const SHORTCUTS: Shortcut[] = [
    { key: "deals", href: routes.deals.generate(), icon: BadgePercent, tone: "bg-danger-soft text-danger-ink" },
    {
        key: "bestSellers",
        href: routes.products.generate(undefined, { sort: "popularity" }),
        icon: Flame,
        tone: "bg-warning-soft text-warning-ink",
    },
    {
        key: "newest",
        href: routes.products.generate(undefined, { sort: "newest" }),
        icon: Sparkles,
        tone: "bg-success-soft text-success-ink",
    },
    {
        key: "featured",
        href: routes.products.generate(undefined, { featured: "1" }),
        icon: Award,
        tone: "bg-accent-soft text-accent-ink",
    },
    { key: "categories", href: routes.categories.generate(), icon: LayoutGrid, tone: "bg-info-soft text-info-ink" },
    { key: "brands", href: routes.brands.generate(), icon: Tags, tone: "bg-accent-soft text-accent-ink" },
    { key: "orders", href: routes.account.orders.generate(), icon: Package, tone: "bg-muted text-foreground" },
    { key: "lists", href: routes.account.lists.generate(), icon: Heart, tone: "bg-danger-soft text-danger-ink" },
];

/**
 * Quick-access shortcuts: round icon tiles with two-line labels; a scroller on phones, 8-up from `md`
 * (6-up without the account shortcuts).
 */
export function Shortcuts({ accountLinks = true }: { accountLinks?: boolean }) {
    const t = useTranslations("bazaar.home.shortcuts");
    const items = visibleShortcuts(SHORTCUTS, accountLinks);
    return (
        <nav aria-label={t("title")}>
            <ul
                className={cn(
                    "-mx-4 flex gap-1 overflow-x-auto px-4 scrollbar-none md:mx-0 md:grid md:px-0",
                    items.length === SHORTCUTS.length ? "md:grid-cols-8" : "md:grid-cols-6",
                )}
            >
                {items.map(({ key, href, icon: Icon, tone }) => (
                    <li key={key} className="w-[4.75rem] shrink-0 md:w-auto">
                        <ShopLink
                            href={href}
                            className={cn(
                                "group flex flex-col items-center gap-1.5 rounded-tile px-1 py-1.5 text-center",
                                FOCUS_RING,
                            )}
                        >
                            <span
                                className={cn(
                                    "grid size-13 place-items-center rounded-full transition-transform group-hover:-translate-y-0.5 lg:size-15",
                                    tone,
                                )}
                            >
                                <Icon aria-hidden="true" strokeWidth={1.7} className="size-6 lg:size-7" />
                            </span>
                            <span className="line-clamp-2 text-caption leading-4 font-medium text-foreground lg:text-body-sm">
                                {t(key)}
                            </span>
                        </ShopLink>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

/**
 * "Top offers in ‹category›" cards: a 2×2 grid of product shots with their live discount and a
 * "see products" button. About 1.2 cards per view on phones (scroll), four across on desktop.
 */
export function OfferGrids({ grids }: { grids: readonly CategoryProducts[] }) {
    const t = useTranslations("bazaar.home.offers");
    if (grids.length === 0) return null;
    return (
        <Rail label={t("label")} itemClassName="w-72 lg:w-[calc((100%-1.5rem)/4)]" className="gap-2 pb-1">
            {grids.map(({ node, products }) => {
                const onSale = products.some((p) => p.on_sale);
                const title = t(onSale ? "titleOnSale" : "title", { category: node.name });
                const href = onSale ? routes.products.generate(undefined, { category: node.id, on_sale: "1" }) : node.href;
                return (
                    <section
                        key={node.id}
                        aria-label={title}
                        className="flex h-full flex-col gap-3 rounded-banner border border-divider bg-surface p-3"
                    >
                        <h2 className="line-clamp-1 text-body font-bold text-foreground">{title}</h2>
                        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-tile bg-divider">
                            {onSaleFirst(products).map((product) => (
                                <li key={product.id} className="bg-surface">
                                    <ShopLink
                                        href={productHref(product)}
                                        className={cn("relative block aspect-square", FOCUS_RING)}
                                    >
                                        <ProductImage
                                            src={productImageSrc(product)}
                                            alt={product.name ?? ""}
                                            sizes="(min-width: 1024px) 150px, 135px"
                                        />
                                        <DiscountBadge
                                            percent={saleDiscount(product)}
                                            className="absolute start-1.5 bottom-1.5"
                                        />
                                    </ShopLink>
                                </li>
                            ))}
                        </ul>
                        <ShopLink
                            href={href}
                            className={buttonClasses({ variant: "outline", size: "sm", block: true, className: "mt-auto" })}
                        >
                            {t("cta")}
                            <ChevronForward className="size-3.5" />
                        </ShopLink>
                    </section>
                );
            })}
        </Rail>
    );
}

/** Banner looks, alternating so a pair never repeats: the deal gradient, then the soft accent. */
const BANNER_TONES = [
    "bg-linear-to-l from-deal to-deal-strong text-deal-foreground rtl:bg-linear-to-r",
    "bg-accent-soft text-foreground",
] as const;

/**
 * A pair of promo banners generated from real data ("up to N% off ‹category›" with that category's
 * product shots), standing in for operator-managed banners until the API has them (gap G7).
 */
export function PromoBanners({ banners }: { banners: readonly PromoBanner[] }) {
    const t = useTranslations("bazaar.home.banners");
    const locale = useLocale();
    if (banners.length === 0) return null;
    return (
        <section aria-label={t("label")}>
            <ul className={cn("grid gap-2 lg:gap-4", banners.length > 1 && "grid-cols-2")}>
                {banners.map((banner, index) => {
                    const tone = BANNER_TONES[index % BANNER_TONES.length];
                    const onGradient = index % BANNER_TONES.length === 0;
                    return (
                        <li key={banner.category.id}>
                            <ShopLink
                                href={banner.href}
                                className={cn(
                                    "group relative flex aspect-[16/10] overflow-hidden rounded-banner sm:aspect-[2.4/1] lg:aspect-[3/1]",
                                    tone,
                                    FOCUS_RING,
                                )}
                            >
                                <span className="relative z-[1] flex max-w-[64%] flex-col justify-start gap-0.5 ps-3 pt-3 sm:max-w-[58%] sm:justify-center sm:ps-5 sm:pt-0 lg:gap-1.5 lg:ps-8">
                                    <span className="text-body leading-6 font-black sm:text-title-sm lg:text-headline">
                                        {banner.kind === "discount" && banner.percent
                                            ? t("upTo", { percent: formatNumber(banner.percent, locale) })
                                            : t("explore")}
                                    </span>
                                    <span
                                        className={cn(
                                            "line-clamp-2 text-caption sm:text-body-sm lg:text-body",
                                            onGradient ? "text-deal-foreground/85" : "text-muted-foreground",
                                        )}
                                    >
                                        {banner.category.name}
                                    </span>
                                    <span
                                        className={cn(
                                            "mt-1 hidden items-center gap-0.5 text-body-sm font-bold sm:inline-flex",
                                            onGradient ? "text-deal-foreground" : "text-accent-ink",
                                        )}
                                    >
                                        {t("cta")}
                                        <ChevronForward className="size-3.5" />
                                    </span>
                                </span>
                                <span aria-hidden="true" className="absolute inset-y-0 end-0 w-[36%] sm:w-[40%]">
                                    {banner.images.map((src, i) => (
                                        <span
                                            key={src}
                                            className={cn(
                                                "absolute aspect-square overflow-hidden rounded-full bg-surface shadow-float transition-transform duration-300 group-hover:scale-[1.03]",
                                                i === 0
                                                    ? "end-2 bottom-2 w-[88%] sm:end-4 sm:top-1/2 sm:bottom-auto sm:h-[72%] sm:w-auto sm:-translate-y-1/2"
                                                    : "start-0 bottom-2 hidden h-[40%] sm:block",
                                            )}
                                        >
                                            <ProductImage src={src} alt="" sizes="(min-width: 1024px) 200px, 110px" />
                                        </span>
                                    ))}
                                </span>
                            </ShopLink>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/**
 * "Shop by category": round tiles for the top categories — the category image when the API sends
 * one, else a real product shot from that category, else its `CategoryIcon`. 4 per row on phones, 8 on desktop.
 */
export function CategoryTiles({
    lists,
    tree,
    title,
    titleAttrs,
    count = 8,
}: {
    lists: readonly CategoryProducts[];
    tree: readonly CategoryNode[];
    /** The merchant's own heading; the template's "shop by category" when absent. */
    title?: string | null;
    titleAttrs?: TitleAttrs;
    /** How many top categories to show (8 = one desktop row). */
    count?: number;
}) {
    const t = useTranslations("bazaar.home");
    if (tree.length === 0) return null;
    const byId = new Map(lists.map((list) => [list.node.id, list.products]));
    const used = new Set<string>();
    return (
        <section aria-labelledby="home-shop-by-category" className="flex flex-col gap-3">
            <SectionHeader
                title={
                    <span id="home-shop-by-category" {...titleAttrs}>
                        {title || t("shopByCategory")}
                    </span>
                }
                href={routes.categories.generate()}
            />
            <ul className="grid grid-cols-4 gap-x-2 gap-y-4 md:grid-cols-6 lg:grid-cols-8">
                {tree.slice(0, count).map((node) => {
                    const image = categoryTileImage(node, byId.get(node.id) ?? [], used);
                    return (
                        <li key={node.id}>
                            <ShopLink
                                href={node.href}
                                className={cn("group flex flex-col items-center gap-2 rounded-tile text-center", FOCUS_RING)}
                            >
                                <span className="relative grid aspect-square w-full max-w-24 place-items-center overflow-hidden rounded-full bg-muted transition-shadow group-hover:shadow-card-hover lg:max-w-28">
                                    {image ? (
                                        <ProductImage
                                            src={image}
                                            alt=""
                                            sizes="(min-width: 1024px) 112px, 80px"
                                            className="p-[14%]"
                                        />
                                    ) : (
                                        <CategoryIcon node={node} strokeWidth={1.5} className="size-8 text-muted-foreground" />
                                    )}
                                </span>
                                <span className="line-clamp-2 text-caption leading-5 font-medium text-foreground lg:text-body-sm">
                                    {node.name}
                                </span>
                            </ShopLink>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/**
 * The best-seller ranked list: 1…9 in columns of three — a scroller of columns on phones, three
 * bordered columns side by side on desktop.
 */
export function BestSellers({
    products,
    title,
    titleAttrs,
    count = 9,
}: {
    products: readonly CardProduct[];
    title?: string | null;
    titleAttrs?: TitleAttrs;
    /** 3, 6 or 9 ranked products (columns of three). */
    count?: number;
}) {
    const t = useTranslations("bazaar.home");
    if (products.length < 3) return null;
    const heading = title || t("bestSellers");
    const columns = chunk(products.slice(0, count), 3);
    return (
        <section
            aria-labelledby="home-best-sellers"
            className="flex flex-col gap-3 lg:rounded-banner lg:border lg:border-divider lg:p-4"
        >
            <SectionHeader
                title={
                    <span id="home-best-sellers" {...titleAttrs}>
                        {heading}
                    </span>
                }
                icon={Trophy}
                href={routes.products.generate(undefined, { sort: "popularity" })}
            />
            <Rail label={heading} itemClassName="w-[17.5rem] lg:w-[calc((100%-2rem)/3)]" className="gap-4" arrows={false}>
                {columns.map((column, c) => (
                    <ol key={c} start={c * 3 + 1} className="flex flex-col divide-y divide-divider">
                        {column.map((product, r) => (
                            <li key={product.id}>
                                <ProductCard product={product} variant="ranked" rank={c * 3 + r + 1} />
                            </li>
                        ))}
                    </ol>
                ))}
            </Rail>
        </section>
    );
}

/** A brand tile row: logo tiles when the API sends brand images, else the brand name set as a wordmark. */
export function BrandRow({
    shop,
    brands,
    title,
    titleAttrs,
}: {
    shop: string;
    brands: readonly BrandTileData[];
    title?: string | null;
    titleAttrs?: TitleAttrs;
}) {
    const t = useTranslations("bazaar.home");
    if (brands.length < 3) return null;
    const heading = title || t("brands", { shop });
    return (
        <section aria-labelledby="home-brands" className="flex flex-col gap-3">
            <SectionHeader
                title={
                    <span id="home-brands" {...titleAttrs}>
                        {heading}
                    </span>
                }
                icon={Award}
                href={routes.brands.generate()}
            />
            <Rail label={heading} itemClassName="w-28 lg:w-36">
                {brands.map((brand) => (
                    <BrandTile key={brand.id} brand={brand} label={t("brandProducts", { brand: brand.name })} />
                ))}
            </Rail>
        </section>
    );
}

/** The trust strip: what the shop really has — catalog size, categories, brands and live offers. */
export function TrustStrip({
    shop,
    productCount,
    categoryCount,
    brandCount,
    dealCount,
    surface = "bg-muted",
}: {
    shop: string;
    productCount: number | null;
    categoryCount: number;
    brandCount: number;
    dealCount: number | null;
    /** The strip's tone classes (`toneClasses()`); today's muted fill by default. */
    surface?: string;
}) {
    const t = useTranslations("bazaar.home.trust");
    const locale = useLocale();
    const items: { key: string; icon: LucideIcon; title: string; body: string }[] = [];
    if (productCount && productCount > 0) {
        items.push({
            key: "products",
            icon: PackageSearch,
            title: t("products", { formatted: formatNumber(productCount, locale) }),
            body: t("productsBody"),
        });
    }
    if (categoryCount > 0) {
        items.push({
            key: "categories",
            icon: LayoutGrid,
            title: t("categories", { formatted: formatNumber(categoryCount, locale) }),
            body: t("categoriesBody"),
        });
    }
    if (brandCount > 0) {
        items.push({
            key: "brands",
            icon: Tags,
            title: t("brands", { formatted: formatNumber(brandCount, locale) }),
            body: t("brandsBody"),
        });
    }
    if (dealCount && dealCount > 0) {
        items.push({
            key: "deals",
            icon: BadgePercent,
            title: t("deals", { formatted: formatNumber(dealCount, locale) }),
            body: t("dealsBody"),
        });
    }
    return (
        <section aria-label={t("label", { shop })} className={cn("rounded-banner p-4 lg:p-6", surface)}>
            <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {items.map(({ key, icon: Icon, title, body }) => (
                    <li key={key} className="flex items-center gap-3">
                        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-accent-ink shadow-xs">
                            <Icon aria-hidden="true" strokeWidth={1.7} className="size-5.5" />
                        </span>
                        <span className="flex min-w-0 flex-col">
                            <span className="text-body-sm font-bold text-foreground lg:text-body">{title}</span>
                            <span className="text-caption text-muted-foreground lg:text-body-sm">{body}</span>
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
