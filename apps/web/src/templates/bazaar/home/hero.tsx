"use client";

import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";

import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { heroTagline } from "../lib/home";
import { productHref, saleDiscount } from "../lib/product";
import { DiscountBadge, PriceBlock } from "../product/price-block";
import type { ShopBrand } from "../shell/brand";
import { Carousel } from "../ui/carousel";
import { slideLabels } from "../ui/carousel-labels";
import { SkeletonText } from "../ui/feedback";
import { ChevronForward } from "../ui/layout";
import { buttonClasses } from "../ui/styles";

import { HERO_SLIDE_CLASS } from "./hero-geometry";
import type { HeroProduct } from "./load-home";

/**
 * The generated home hero, shown only while the shop has no live `home_hero` banners (the merchant's
 * own artwork, {@link BannerCarousel}, replaces it). A brand slide (headline, catalog size, "start
 * shopping", three product shots on white stages over the accent gradient) followed by one slide
 * per featured product: a large, uncropped product shot on a white stage, name, live discount,
 * price, "view product". Images are the largest the catalog payload offers, never the thumbnail.
 * Autoplays every 6s with a pause control.
 */
export function HeroCarousel({
    brand,
    products,
    productCount,
}: {
    brand: ShopBrand;
    products: readonly HeroProduct[];
    productCount: number | null;
}) {
    const t = useTranslations("bazaar.home.hero");
    const locale = useLocale();
    return (
        <Carousel
            label={t("label", { shop: brand.name })}
            labels={{
                slide: slideLabels(products.length + 1, (index, count) => t("slide", { index, count }), locale),
                pause: t("pause"),
                play: t("play"),
            }}
            autoplay={6000}
            className="overflow-hidden rounded-banner"
            slideClassName={HERO_SLIDE_CLASS}
        >
            <BrandSlide brand={brand} products={products} productCount={productCount} />
            {products.map((product) => (
                <ProductSlide key={product.id} product={product} shop={brand.name} />
            ))}
        </Carousel>
    );
}

/**
 * The generated hero before its products are known: the same brand slide with its words and links
 * already there, and the product shots' stages empty. `productCount` is `undefined` while unknown.
 */
export function HeroPlaceholder({ brand, productCount }: { brand: ShopBrand; productCount: number | null | undefined }) {
    return (
        <div className="overflow-hidden rounded-banner">
            <div className={HERO_SLIDE_CLASS}>
                <BrandSlide brand={brand} products={PENDING_SHOTS} productCount={productCount} />
            </div>
        </div>
    );
}

/** The three stages of the brand slide, without their photos. */
const PENDING_SHOTS: readonly Pick<HeroProduct, "id" | "image_url">[] = [1, 2, 3].map((id) => ({ id, image_url: null }));

/** A product shot on a white stage: contained (never cropped), multiplied so white backdrops dissolve. */
function Stage({
    src,
    alt,
    sizes,
    priority = false,
    className,
}: {
    src: string | null;
    alt: string;
    sizes: string;
    priority?: boolean;
    className?: string;
}) {
    return (
        <span className={cn("relative block overflow-hidden rounded-card bg-surface shadow-float", className)}>
            {src ? (
                <Image
                    src={src}
                    alt={alt}
                    fill
                    sizes={sizes}
                    loading={priority ? "eager" : "lazy"}
                    fetchPriority={priority ? "high" : undefined}
                    className="object-contain p-[9%] mix-blend-multiply"
                />
            ) : null}
        </span>
    );
}

function BrandSlide({
    brand,
    products,
    productCount,
}: {
    brand: ShopBrand;
    products: readonly Pick<HeroProduct, "id" | "image_url">[];
    productCount: number | null | undefined;
}) {
    const t = useTranslations("bazaar.home.hero");
    const locale = useLocale();
    const shots = products.slice(0, 3);
    return (
        <div className="relative flex size-full items-center overflow-hidden bg-linear-to-l from-deal to-deal-strong px-5 text-deal-foreground sm:px-8 lg:px-14 rtl:bg-linear-to-r">
            <span
                aria-hidden="true"
                className="absolute -end-24 -top-32 size-96 rounded-full bg-deal-foreground/10 lg:size-[34rem]"
            />
            <span aria-hidden="true" className="absolute -bottom-40 end-1/4 size-72 rounded-full bg-deal-foreground/5" />
            <div className="relative z-[1] flex max-w-[52%] flex-col items-start gap-2 sm:max-w-[48%] lg:max-w-[42%] lg:gap-4">
                <p className="text-title-sm leading-7 font-black text-balance sm:text-headline lg:text-display lg:leading-[2.75rem]">
                    <bdi>{heroTagline(brand.tagline, locale) ?? (locale === "fa" ? brand.name : t("headline"))}</bdi>
                </p>
                {productCount === undefined ? (
                    <SkeletonText
                        className="text-body-sm lg:text-body"
                        widths={["w-40 lg:w-80"]}
                        barClassName="bg-deal-foreground/30"
                    />
                ) : (
                    <p className="line-clamp-2 text-body-sm text-deal-foreground/85 lg:text-body">
                        {productCount && productCount > 0
                            ? t("catalog", { formatted: formatNumber(productCount, locale) })
                            : t("catalogEmpty")}
                    </p>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-2">
                    <ShopLink
                        href={routes.products.generate()}
                        className={cn(
                            buttonClasses({ variant: "outline", size: "sm" }),
                            "border-transparent bg-surface text-accent-ink hover:bg-surface/90 lg:h-11 lg:px-5 lg:text-body",
                        )}
                    >
                        {t("brandCta")}
                        <ChevronForward className="size-3.5" />
                    </ShopLink>
                    <ShopLink
                        href={routes.categories.generate()}
                        className={cn(
                            buttonClasses({ variant: "on-deal", size: "sm" }),
                            "hidden sm:inline-flex lg:h-11 lg:px-5 lg:text-body",
                        )}
                    >
                        {t("brandSecondary")}
                    </ShopLink>
                </div>
            </div>
            {shots.length > 0 ? (
                <div
                    aria-hidden="true"
                    className="absolute top-[8%] bottom-[20%] end-4 lg:bottom-[10%] flex w-[44%] items-center justify-end gap-2 sm:end-8 lg:end-14 lg:w-[48%] lg:gap-4"
                >
                    {shots.map((product, index) => (
                        <Stage
                            key={product.id}
                            src={product.image_url}
                            alt=""
                            sizes="(min-width: 1024px) 240px, 120px"
                            priority={index === 0}
                            className={cn(
                                "aspect-square shrink-0",
                                index === 0 ? "h-[92%]" : "h-[66%]",
                                index > 0 && "hidden sm:block",
                            )}
                        />
                    ))}
                </div>
            ) : null}
        </div>
    );
}

function ProductSlide({ product, shop }: { product: HeroProduct; shop: string }) {
    const t = useTranslations("bazaar.home.hero");
    const name = product.name ?? "";
    const discount = saleDiscount(product);
    return (
        <div className="relative flex size-full items-center overflow-hidden bg-linear-to-l from-accent-soft via-surface to-accent-soft px-5 sm:px-8 lg:px-14 rtl:bg-linear-to-r">
            <span
                aria-hidden="true"
                className="absolute -end-28 top-1/2 size-[26rem] -translate-y-1/2 rounded-full bg-accent/10 lg:size-[40rem]"
            />
            <div className="relative z-[1] flex max-w-[54%] flex-col items-start gap-1.5 sm:max-w-[50%] lg:max-w-[46%] lg:gap-3">
                <span className="rounded-pill bg-surface px-2.5 py-0.5 text-caption font-bold text-accent-ink shadow-xs lg:text-body-sm">
                    {discount ? t("dealEyebrow") : t("productEyebrow", { shop })}
                </span>
                <p className="line-clamp-2 text-body leading-6 font-black text-balance text-foreground sm:text-title-sm lg:line-clamp-3 lg:text-headline lg:leading-9">
                    <bdi>{name}</bdi>
                </p>
                <PriceBlock
                    effective={product.effective_price}
                    regular={product.regular_price}
                    onSale={product.on_sale}
                    size="md"
                    align="start"
                    layout="inline"
                    className="max-lg:[&_del]:hidden"
                />
                <ShopLink
                    href={productHref(product)}
                    className={cn(buttonClasses({ variant: "primary", size: "sm" }), "mt-1 lg:h-11 lg:px-5 lg:text-body")}
                >
                    {t("productCta")}
                    <ChevronForward className="size-3.5" />
                </ShopLink>
            </div>
            <div className="absolute top-[7%] bottom-[18%] end-4 lg:bottom-[7%] flex w-[42%] items-center justify-center sm:end-8 lg:end-14 lg:w-[40%]">
                <Stage
                    src={product.image_url}
                    alt={name}
                    sizes="(min-width: 1024px) 420px, 45vw"
                    className="aspect-square h-full max-w-full"
                />
                {discount ? (
                    <DiscountBadge
                        percent={discount}
                        className="absolute top-[6%] start-[4%] h-6 px-2 text-body-sm lg:h-7 lg:text-body"
                    />
                ) : null}
            </div>
        </div>
    );
}
