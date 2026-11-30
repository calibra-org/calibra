import type { LocalizedText, Slide } from "@calibra/composer";

import type { ResolvedRefs } from "#/composer/runtime/types";
import type { StorefrontBanner } from "#/lib/data";

import { BannerCarousel } from "../../home/banner-carousel";
import { HeroCarousel } from "../../home/hero";
import type { HomeCategories, HomeTop } from "../../home/load-home";
import { PromoTiles } from "../../home/promo-tiles";
import { PromoBanners } from "../../home/sections";
import { type Aspect, placementBanners } from "../../lib/banners";
import { buildPromoBanners } from "../../lib/home";
import { type HomeContext, type HomeRenderer, homeCategories, homeTop } from "../home/context";

/**
 * The bazaar's banner sections as Composer renderers (owned by the banners builder after
 * Foundation). A section whose `source` still names a legacy placement renders the shop's
 * `/storefront/placements` banners exactly as the hand-written home did (with the same generated
 * hero / automatic category-discount fallbacks); once its slides were adopted into the design, it
 * renders them (published media resolved by the API, schedules already applied).
 */

/** Two wide pair banners side by side; stacked on phones, where they keep their full width. */
const PAIR_GRID_CLASS = "grid-cols-1 sm:grid-cols-2";

function text(value: LocalizedText | null | undefined, locale: string): string | null {
    if (!value) return null;
    return (locale === "en" ? value.en || value.fa : value.fa) || null;
}

/** Design slides → the banner shape the existing carousel / tiles render (missing artwork skipped). */
export function slidesToBanners(slides: readonly Slide[], refs: ResolvedRefs, locale: string): StorefrontBanner[] {
    const out: StorefrontBanner[] = [];
    slides.forEach((slide, index) => {
        const image = refs.media[String(slide.image.media_id)];
        if (!image) return;
        const mobile = slide.mobile_image ? refs.media[String(slide.mobile_image.media_id)] : undefined;
        out.push({
            id: index + 1,
            link_url: slide.link,
            alt: text(slide.alt, locale) ?? "",
            title: text(slide.title, locale),
            subtitle: text(slide.subtitle, locale),
            cta_label: text(slide.cta, locale),
            image: { url: image.url, width: image.width, height: image.height },
            mobile_image: mobile ? { url: mobile.url, width: mobile.width, height: mobile.height } : null,
        });
    });
    return out;
}

interface BannerSettings {
    source?: { legacy_placement: string } | null;
    slides?: Slide[];
    fallback?: string;
}

/** The section's banners: the legacy placement's, else its own slides, else none. */
function bannersFor(settings: BannerSettings, top: HomeTop, context: HomeContext, aspect: { desktop: Aspect; mobile: Aspect }) {
    if (settings.source?.legacy_placement) return placementBanners(top.placements, settings.source.legacy_placement);
    const banners = slidesToBanners(settings.slides ?? [], context.refs, context.locale);
    if (banners.length === 0) return null;
    const anyMobile = banners.some((banner) => banner.mobile_image !== null);
    return { banners, desktop: aspect.desktop, mobile: anyMobile ? aspect.mobile : aspect.desktop };
}

const HERO_ASPECT = { desktop: { width: 1800, height: 500 }, mobile: { width: 1200, height: 600 } };
const TILE_ASPECT = { desktop: { width: 900, height: 450 }, mobile: { width: 900, height: 450 } };
const PAIR_ASPECT = { desktop: { width: 1200, height: 400 }, mobile: { width: 1200, height: 600 } };

export const BANNER_RENDERERS: Record<string, HomeRenderer> = {
    "bazaar.hero": {
        load: () => homeTop(),
        Component: ({ data, settings, context }) => {
            const top = data as HomeTop;
            const own = settings as BannerSettings;
            const hero = bannersFor(own, top, context, HERO_ASPECT);
            if (hero)
                return (
                    <BannerCarousel
                        shop={context.shell.brand.name}
                        banners={hero.banners}
                        desktop={hero.desktop}
                        mobile={hero.mobile}
                    />
                );
            if (own.fallback === "none") return null;
            return <HeroCarousel brand={context.shell.brand} products={top.hero} productCount={top.productCount} />;
        },
    },
    "bazaar.promo_tiles": {
        load: () => homeTop(),
        Component: ({ data, settings, context }) => {
            const promo = bannersFor(settings as BannerSettings, data as HomeTop, context, TILE_ASPECT);
            return promo ? (
                <PromoTiles
                    shop={context.shell.brand.name}
                    banners={promo.banners}
                    desktop={promo.desktop}
                    mobile={promo.mobile}
                />
            ) : null;
        },
    },
    "bazaar.banner_pair": {
        load: async (context) => ({ top: await homeTop(), categories: await homeCategories(context.shell.tree) }),
        Component: ({ data, settings, context, ordinal }) => {
            const { top, categories } = data as { top: HomeTop; categories: HomeCategories };
            const own = settings as BannerSettings;
            const pair = bannersFor(own, top, context, PAIR_ASPECT);
            if (pair) {
                return (
                    <PromoTiles
                        shop={context.shell.brand.name}
                        banners={pair.banners}
                        desktop={pair.desktop}
                        mobile={pair.mobile}
                        gridClass={PAIR_GRID_CLASS}
                    />
                );
            }
            if (own.fallback === "none") return null;
            /** The automatic category-discount pair: the 1st pair section takes banners 1–2, the 2nd 3–4, … */
            return <PromoBanners banners={buildPromoBanners(categories.lists).slice(ordinal * 2, ordinal * 2 + 2)} />;
        },
    },
};
