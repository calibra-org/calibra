"use client";

import { useLocale, useTranslations } from "next-intl";

import type { StorefrontBanner } from "#/lib/data";
import { formatNumber } from "#/lib/format";

import { type Aspect, bannerLabel } from "../lib/banners";
import { Carousel } from "../ui/carousel";

import { BANNER_BOX_CLASS, BannerLink, BannerOverlay, BannerPicture, bannerAspectStyle } from "./banner-art";

/**
 * The merchant's home hero (`home_hero` placement): full-bleed rounded artwork, one banner per
 * slide, art-directed per breakpoint (taller mobile artwork below `md`), the first slide eager and
 * high priority. Autoplays every 6s with a pause control, holds on hover/focus, swipes in the
 * page's direction, and names every slide and dot (the shared {@link Carousel}).
 */
export function BannerCarousel({
    shop,
    banners,
    desktop,
    mobile,
}: {
    shop: string;
    banners: readonly StorefrontBanner[];
    desktop: Aspect;
    mobile: Aspect;
}) {
    const t = useTranslations("bazaar.home.hero");
    const locale = useLocale();
    return (
        <div style={bannerAspectStyle(desktop, mobile)}>
            <Carousel
                label={t("label", { shop })}
                labels={{
                    slide: (index, count) =>
                        t("slide", { index: formatNumber(index, locale), count: formatNumber(count, locale) }),
                    pause: t("pause"),
                    play: t("play"),
                }}
                autoplay={banners.length > 1 ? 6000 : undefined}
                className="overflow-hidden rounded-banner bg-muted"
                slideClassName={BANNER_BOX_CLASS}
            >
                {banners.map((banner, index) => (
                    <BannerLink
                        key={banner.id}
                        link={banner.link_url}
                        label={bannerLabel(banner, t("bannerFallback", { shop }))}
                        className="size-full"
                    >
                        <BannerPicture
                            banner={banner}
                            desktop={desktop}
                            mobile={mobile}
                            alt={banner.alt}
                            sizes="(min-width: 1344px) 1296px, calc(100vw - 48px)"
                            mobileSizes="calc(100vw - 32px)"
                            priority={index === 0}
                        />
                        <BannerOverlay banner={banner} />
                    </BannerLink>
                ))}
            </Carousel>
        </div>
    );
}
