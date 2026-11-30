"use client";

import { useLocale, useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

import { heroTagline } from "../lib/home";
import { productHref, saleDiscount } from "../lib/product";
import { DiscountBadge, PriceBlock } from "../product/price-block";
import { ProductImage } from "../product/product-image";
import type { ShopBrand } from "../shell/brand";
import { Carousel } from "../ui/carousel";
import { ChevronForward } from "../ui/layout";
import { buttonClasses } from "../ui/styles";

import { HERO_SLIDE_CLASS } from "./hero-geometry";

/**
 * The home hero carousel: a brand slide (shop name, tagline, catalog size, "start shopping", a
 * collage of real product shots on the accent gradient) followed by one slide per featured product
 * (image, name, live discount, price, "view product"). Built from branding + the catalog because the
 * API has no banner management yet (gap G7). Autoplays every 6s with a pause control.
 */
export function HeroCarousel({
    brand,
    products,
    productCount,
}: {
    brand: ShopBrand;
    products: readonly CardProduct[];
    productCount: number | null;
}) {
    const t = useTranslations("bazaar.home.hero");
    const locale = useLocale();
    return (
        <Carousel
            label={t("label", { shop: brand.name })}
            labels={{
                slide: (index, count) => t("slide", { index: formatNumber(index, locale), count: formatNumber(count, locale) }),
                pause: t("pause"),
                play: t("play"),
            }}
            autoplay={6000}
            className="overflow-hidden rounded-banner"
            slideClassName={HERO_SLIDE_CLASS}
        >
            <BrandSlide brand={brand} products={products} productCount={productCount} />
            {products.map((product, index) => (
                <ProductSlide key={product.id} product={product} shop={brand.name} priority={index === 0} />
            ))}
        </Carousel>
    );
}

function BrandSlide({
    brand,
    products,
    productCount,
}: {
    brand: ShopBrand;
    products: readonly CardProduct[];
    productCount: number | null;
}) {
    const t = useTranslations("bazaar.home.hero");
    const locale = useLocale();
    const collage = products.slice(0, 3);
    return (
        <div className="relative flex size-full items-center overflow-hidden bg-linear-to-l from-deal to-deal-strong px-5 text-deal-foreground sm:px-8 lg:px-14 rtl:bg-linear-to-r">
            <span
                aria-hidden="true"
                className="absolute -end-16 -top-24 size-72 rounded-full bg-deal-foreground/10 lg:size-[28rem]"
            />
            <span aria-hidden="true" className="absolute -bottom-28 end-1/3 size-56 rounded-full bg-deal-foreground/5" />
            <div className="relative z-[1] flex max-w-[62%] flex-col items-start gap-2 sm:max-w-[55%] lg:gap-4">
                <p className="text-title-sm leading-7 font-black text-balance sm:text-headline lg:text-display">
                    <bdi>{heroTagline(brand.tagline, locale) ?? (locale === "fa" ? brand.name : t("headline"))}</bdi>
                </p>
                <p className="line-clamp-2 text-body-sm text-deal-foreground/85 lg:text-body">
                    {productCount && productCount > 0
                        ? t("catalog", { formatted: formatNumber(productCount, locale) })
                        : t("catalogEmpty")}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Link
                        href="/products"
                        className={cn(
                            buttonClasses({ variant: "outline", size: "sm" }),
                            "border-transparent bg-surface text-accent-ink hover:bg-surface/90 lg:h-11 lg:px-5 lg:text-body",
                        )}
                    >
                        {t("brandCta")}
                        <ChevronForward className="size-3.5" />
                    </Link>
                    <Link
                        href="/categories"
                        className={cn(
                            buttonClasses({ variant: "on-deal", size: "sm" }),
                            "hidden sm:inline-flex lg:h-11 lg:px-5 lg:text-body",
                        )}
                    >
                        {t("brandSecondary")}
                    </Link>
                </div>
            </div>
            {collage.length > 0 ? (
                <div
                    aria-hidden="true"
                    className="absolute inset-y-0 end-3 flex w-[38%] items-center justify-center sm:end-8 lg:end-16 lg:w-[34%]"
                >
                    <div className="relative aspect-square w-full max-w-72">
                        {collage.map((product, index) => (
                            <span
                                key={product.id}
                                className={cn(
                                    "absolute overflow-hidden rounded-full bg-surface shadow-float",
                                    COLLAGE_SPOTS[index],
                                )}
                            >
                                <ProductImage
                                    src={product.featured_image_url}
                                    alt=""
                                    sizes="(min-width: 1024px) 200px, 120px"
                                    priority={index === 0}
                                />
                            </span>
                        ))}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

/** Where the three collage circles sit inside the brand slide's square. */
const COLLAGE_SPOTS = ["inset-[14%] z-[2]", "start-0 top-0 size-[42%] z-[1]", "end-0 bottom-0 size-[38%] z-[3]"];

function ProductSlide({ product, shop, priority }: { product: CardProduct; shop: string; priority: boolean }) {
    const t = useTranslations("bazaar.home.hero");
    const name = product.name ?? "";
    const discount = saleDiscount(product);
    return (
        <div className="relative flex size-full items-center overflow-hidden bg-accent-soft px-5 sm:px-8 lg:px-14">
            <span
                aria-hidden="true"
                className="absolute -start-20 -bottom-32 size-72 rounded-full bg-surface/60 lg:size-[26rem]"
            />
            <div className="relative z-[1] flex max-w-[58%] flex-col items-start gap-1.5 sm:max-w-[52%] lg:gap-3">
                <span className="text-caption font-bold text-accent-ink lg:text-body-sm">
                    {discount ? t("dealEyebrow") : t("productEyebrow", { shop })}
                </span>
                <p className="line-clamp-2 text-body leading-6 font-black text-balance text-foreground sm:text-title-sm lg:line-clamp-3 lg:text-headline lg:leading-9">
                    <bdi>{name}</bdi>
                </p>
                <div className="flex items-center gap-2">
                    <PriceBlock
                        effective={product.effective_price}
                        regular={product.regular_price}
                        onSale={product.on_sale}
                        size="md"
                        align="start"
                        layout="inline"
                        className="max-lg:[&_del]:hidden"
                    />
                </div>
                <Link
                    href={productHref(product)}
                    className={cn(buttonClasses({ variant: "primary", size: "sm" }), "mt-1 lg:h-11 lg:px-5 lg:text-body")}
                >
                    {t("productCta")}
                    <ChevronForward className="size-3.5" />
                </Link>
            </div>
            <div className="absolute inset-y-[8%] end-3 flex w-[40%] items-center justify-center sm:end-8 lg:end-16 lg:w-[32%]">
                <div className="relative aspect-square h-full max-h-full overflow-hidden rounded-full bg-surface shadow-float">
                    <ProductImage
                        src={product.featured_image_url}
                        alt={name}
                        sizes="(min-width: 1024px) 320px, 160px"
                        priority={priority}
                    />
                </div>
                {discount ? (
                    <DiscountBadge percent={discount} className="absolute top-[6%] start-[6%] h-6 px-2 text-body-sm" />
                ) : null}
            </div>
        </div>
    );
}
