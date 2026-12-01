"use client";

import { useLocale, useTranslations } from "next-intl";

import type { StorefrontBanner } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { type Aspect, bannerLabel } from "../lib/banners";
import type { BannerSizes } from "../lib/section-width";
import { Carousel } from "../ui/carousel";

import { BANNER_BOX_CLASS, BannerLink, BannerOverlay, BannerPicture, bannerAspectStyle } from "./banner-art";

/**
 * The merchant's home hero (`home_hero` placement): rounded artwork inside the page, one banner per
 * slide, art-directed per breakpoint (taller mobile artwork below `md`), the first slide eager and
 * high priority. Autoplays every 6s with a pause control, holds on hover/focus, swipes in the
 * page's direction, and names every slide and dot (the shared {@link Carousel}).
 *
 * Inside a full-width `SectionWidth` it runs edge to edge: square corners, the height capped on
 * wide screens (the artwork is centre-cropped), and the copy, arrows and phone dots aligned to the
 * page container's inner edges. Those switches are CSS (`bleed-*`), so the markup is the same for
 * both widths; only `sizes` differs.
 */
export function BannerCarousel({
    shop,
    banners,
    desktop,
    mobile,
    sizes,
}: {
    shop: string;
    banners: readonly StorefrontBanner[];
    desktop: Aspect;
    mobile: Aspect;
    /** Image `sizes` for the width it is drawn at (`bannerSizes`). */
    sizes: BannerSizes;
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
                className="overflow-hidden rounded-banner bg-muted bleed-flat"
                slideClassName={cn(BANNER_BOX_CLASS, "bleed-cap")}
                arrowClassName={{ start: "bleed-start", end: "bleed-end" }}
                controlsClassName="bleed-end-phone"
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
                            sizes={sizes.sizes}
                            mobileSizes={sizes.mobileSizes}
                            priority={index === 0}
                        />
                        <BannerOverlay banner={banner} />
                    </BannerLink>
                ))}
            </Carousel>
        </div>
    );
}
