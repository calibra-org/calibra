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
import type { ReactNode } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { formatNumber } from "#/lib/format";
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
    visibleShortcuts,
} from "../lib/home";
import { chunk } from "../lib/rail";
import { BrandTile } from "../product/brand-tile";
import { CARD_DETAILS, CARD_FRAME, CARD_IMAGE_BOX, CARD_TITLE } from "../product/card-frame";
import { ProductCard } from "../product/product-card";
import { ProductImage } from "../product/product-image";
import type { TitleAttrs } from "../product/product-rail";
import { CategoryIcon } from "../ui/category-icon";
import { Skeleton, SkeletonText } from "../ui/feedback";
import { ChevronForward, SectionHeader } from "../ui/layout";
import { Rail } from "../ui/rail";
import { FOCUS_RING } from "../ui/styles";

/**
 * The home page's sections. Server components over plain data (loaded by the page); each renders
 * nothing when its data is empty, so a small shop gets a shorter page instead of empty boxes.
 */

/**
 * The one-line call-to-action bar under the hero: how many products are on sale now → `/deals`.
 * `dealCount` is `undefined` while the number is still on its way: only the words wait.
 */
export function PromoStrip({ dealCount, look = STRIP_STYLES.deal }: { dealCount: number | null | undefined; look?: StripStyle }) {
    const t = useTranslations("bazaar.home.promo");
    const locale = useLocale();
    if (dealCount === 0) return null;
    return (
        <ShopLink
            href={routes.deals.generate()}
            className={cn("group flex h-11 items-center gap-3 rounded-pill ps-4 pe-2 lg:h-12", look.bar, FOCUS_RING)}
        >
            <BadgePercent aria-hidden="true" className="size-5 shrink-0" />
            {dealCount === undefined ? (
                <SkeletonText
                    className="min-w-0 flex-1 text-body-sm lg:text-body"
                    widths={["w-44"]}
                    barClassName="bg-current opacity-30"
                />
            ) : (
                <span className="min-w-0 flex-1 truncate text-body-sm font-bold lg:text-body">
                    {dealCount ? t("deals", { formatted: formatNumber(dealCount, locale) }) : t("dealsGeneric")}
                </span>
            )}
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

/** The box of an automatic promo banner, shared with its loading state. */
const PROMO_BANNER_BOX = "aspect-[16/10] overflow-hidden rounded-banner sm:aspect-[2.4/1] lg:aspect-[3/1]";
const PROMO_BANNER_PAIR = "grid grid-cols-2 gap-2 lg:gap-4";

/** The automatic pair while nothing about it is known. */
export function PromoBannersSkeleton() {
    return (
        <div aria-hidden="true" className={PROMO_BANNER_PAIR}>
            <Skeleton className={PROMO_BANNER_BOX} />
            <Skeleton className={PROMO_BANNER_BOX} />
        </div>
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
            <ul className={banners.length > 1 ? PROMO_BANNER_PAIR : "grid"}>
                {banners.map((banner, index) => {
                    const tone = BANNER_TONES[index % BANNER_TONES.length];
                    const onGradient = index % BANNER_TONES.length === 0;
                    return (
                        <li key={banner.category.id}>
                            <ShopLink
                                href={banner.href}
                                className={cn("group relative flex", PROMO_BANNER_BOX, tone, FOCUS_RING)}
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
    pending = false,
}: {
    lists: readonly CategoryProducts[];
    tree: readonly CategoryNode[];
    /** The merchant's own heading; the template's "shop by category" when absent. */
    title?: string | null;
    titleAttrs?: TitleAttrs;
    /** How many top categories to show (8 = one desktop row). */
    count?: number;
    /** The products are still on their way: a category without its own image keeps an empty circle. */
    pending?: boolean;
}) {
    const t = useTranslations("bazaar.home");
    if (tree.length === 0) return null;
    const byId = new Map(lists.map((list) => [list.node.id, list.products]));
    const used = new Set<string>();
    return (
        <section aria-labelledby={pending ? undefined : "home-shop-by-category"} className="flex flex-col gap-3">
            <SectionHeader
                title={
                    <span id={pending ? undefined : "home-shop-by-category"} {...titleAttrs}>
                        {title || t("shopByCategory")}
                    </span>
                }
                href={routes.categories.generate()}
            />
            <ul className="grid grid-cols-4 gap-x-2 gap-y-4 md:grid-cols-6 lg:grid-cols-8">
                {tree.slice(0, count).map((node) => {
                    const image = categoryTileImage(node, byId.get(node.id) ?? [], used);
                    const waiting = pending && !image;
                    return (
                        <li key={node.id}>
                            <ShopLink
                                href={node.href}
                                className={cn("group flex flex-col items-center gap-2 rounded-tile text-center", FOCUS_RING)}
                            >
                                <span
                                    className={cn(
                                        "relative grid aspect-square w-full max-w-24 place-items-center overflow-hidden rounded-full bg-muted transition-shadow group-hover:shadow-card-hover lg:max-w-28",
                                        waiting && "animate-shimmer",
                                    )}
                                >
                                    {waiting ? null : image ? (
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

/** The ranked list's frame, columns and gaps, shared with its loading state. */
const RANKED_SECTION = "flex flex-col gap-3 lg:rounded-banner lg:border lg:border-divider lg:p-4";
const RANKED_COLUMN_WIDTH = "w-[17.5rem] lg:w-[calc((100%-2rem)/3)]";
const RANKED_COLUMN = "flex flex-col divide-y divide-divider";

/** The ranked list while its products load: the heading, the ranks and the rows are already real. */
export function BestSellersSkeleton({ title, count = 9 }: { title?: ReactNode; count?: number }) {
    const locale = useLocale();
    const ranks = Array.from({ length: count }, (_, index) => index + 1);
    return (
        <div className={RANKED_SECTION}>
            <SectionHeader
                title={title ?? <SkeletonText widths={["w-36"]} />}
                icon={Trophy}
                href={routes.products.generate(undefined, { sort: "popularity" })}
            />
            <div aria-hidden="true" className="flex gap-4 overflow-hidden">
                {chunk(ranks, 3).map((column) => (
                    <div key={column[0]} className={cn("shrink-0", RANKED_COLUMN_WIDTH)}>
                        <div className={RANKED_COLUMN}>
                            {column.map((rank) => (
                                <div key={rank}>
                                    <div className={CARD_FRAME.mini}>
                                        <span className="w-6 shrink-0 text-center text-display leading-none font-black text-accent-ink tabular-nums">
                                            {formatNumber(rank, locale)}
                                        </span>
                                        <Skeleton className={cn("shrink-0", CARD_IMAGE_BOX.mini)} />
                                        <div className={CARD_DETAILS.mini}>
                                            <SkeletonText className={CARD_TITLE} widths={["w-4/5"]} />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </div>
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
        <section aria-labelledby="home-best-sellers" className={RANKED_SECTION}>
            <SectionHeader
                title={
                    <span id="home-best-sellers" {...titleAttrs}>
                        {heading}
                    </span>
                }
                icon={Trophy}
                href={routes.products.generate(undefined, { sort: "popularity" })}
            />
            <Rail label={heading} itemClassName={RANKED_COLUMN_WIDTH} className="gap-4" arrows={false}>
                {columns.map((column, c) => (
                    <ol key={c} start={c * 3 + 1} className={RANKED_COLUMN}>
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

/** The width of a brand tile in its row. */
const BRAND_ITEM = "w-28 lg:w-36";

/** The brand row while it loads: tiles of the real size (`BrandTile`). */
export function BrandRowSkeleton({ title, count }: { title: ReactNode; count: number }) {
    return (
        <div className="flex flex-col gap-3">
            <SectionHeader title={title} icon={Award} href={routes.brands.generate()} />
            <div aria-hidden="true" className="flex gap-2 overflow-hidden">
                {Array.from({ length: count }, (_, index) => (
                    <div
                        key={index}
                        className={cn("shrink-0 rounded-tile border border-divider bg-surface px-2 py-2.5", BRAND_ITEM)}
                    >
                        <span className="grid h-12 place-items-center lg:h-14">
                            <Skeleton shape="line" className="h-4 w-3/4" />
                        </span>
                    </div>
                ))}
            </div>
        </div>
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
            <Rail label={heading} itemClassName={BRAND_ITEM}>
                {brands.map((brand) => (
                    <BrandTile key={brand.id} brand={brand} label={t("brandProducts", { brand: brand.name })} />
                ))}
            </Rail>
        </section>
    );
}

/** The trust strip's frame, shared with its loading state. */
const TRUST_STRIP = "rounded-banner p-4 lg:p-6";
const TRUST_GRID = "grid grid-cols-2 gap-4 lg:grid-cols-4";
const TRUST_ITEM = "flex items-center gap-3";

/** The trust strip while the shop's numbers are not known. */
export function TrustStripSkeleton({ surface = "bg-muted" }: { surface?: string }) {
    return (
        <div aria-hidden="true" className={cn(TRUST_STRIP, surface)}>
            <div className={TRUST_GRID}>
                {Array.from({ length: 4 }, (_, index) => (
                    <div key={index} className={TRUST_ITEM}>
                        <Skeleton shape="circle" className="size-11 shrink-0 bg-surface" />
                        <span className="flex min-w-0 flex-1 flex-col">
                            <SkeletonText className="text-body-sm lg:text-body" widths={["w-3/4"]} barClassName="bg-border" />
                            <SkeletonText className="text-caption lg:text-body-sm" widths={["w-1/2"]} barClassName="bg-border" />
                        </span>
                    </div>
                ))}
            </div>
        </div>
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
        <section aria-label={t("label", { shop })} className={cn(TRUST_STRIP, surface)}>
            <ul className={TRUST_GRID}>
                {items.map(({ key, icon: Icon, title, body }) => (
                    <li key={key} className={TRUST_ITEM}>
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
