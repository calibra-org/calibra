import { useTranslations } from "next-intl";

import type { StorefrontBanner } from "#/lib/data";
import { cn } from "#/templates/bazaar/lib/cn";

import { type Aspect, bannerLabel, promoGridClass } from "../lib/banners";
import type { BannerSizes } from "../lib/section-width";

import { BANNER_BOX_CLASS, BannerLink, BannerOverlay, BannerPicture, bannerAspectStyle } from "./banner-art";

/**
 * The merchant's promo tiles (`home_promo` placement): 2–4 rounded banners, two per row on phones
 * and one row on desktop, each its own link. Lazy-loaded (below the hero), art-directed like the
 * hero. `gridClass` overrides the column layout (the wide banner pairs stack on phones), `sizes`
 * the image sizes (the single image banner drawn edge to edge). Inside a full-width
 * `SectionWidth` a tile loses its corners and hover lift and its copy aligns to the container.
 */
export function PromoTiles({
    shop,
    banners,
    desktop,
    mobile,
    gridClass,
    sizes,
}: {
    shop: string;
    banners: readonly StorefrontBanner[];
    desktop: Aspect;
    mobile: Aspect;
    gridClass?: string;
    sizes?: BannerSizes;
}) {
    const t = useTranslations("bazaar.home.hero");
    if (banners.length === 0) return null;
    const columns = banners.length >= 4 ? 4 : banners.length;
    return (
        <section aria-label={t("promoLabel", { shop })} style={bannerAspectStyle(desktop, mobile)}>
            <ul className={cn("grid gap-2 lg:gap-4", gridClass ?? promoGridClass(banners.length))}>
                {banners.map((banner) => (
                    <li key={banner.id} className="min-w-0">
                        <BannerLink
                            link={banner.link_url}
                            label={bannerLabel(banner, t("bannerFallback", { shop }))}
                            className={cn(
                                "rounded-tile bg-muted transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-card-hover",
                                BANNER_BOX_CLASS,
                                "bleed-flat bleed-still bleed-cap",
                            )}
                        >
                            <BannerPicture
                                banner={banner}
                                desktop={desktop}
                                mobile={mobile}
                                alt={banner.alt}
                                sizes={
                                    sizes?.sizes ??
                                    `(min-width: 1344px) ${Math.round(1296 / columns)}px, ${Math.round(100 / columns)}vw`
                                }
                                mobileSizes={sizes?.mobileSizes ?? (columns === 1 || gridClass ? "100vw" : "50vw")}
                            />
                            <BannerOverlay banner={banner} size="sm" />
                        </BannerLink>
                    </li>
                ))}
            </ul>
        </section>
    );
}
