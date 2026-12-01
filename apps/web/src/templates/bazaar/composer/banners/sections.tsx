import type { LocalizedText, Slide } from "@calibra/composer";
import { liveSlides, sectionWidth } from "@calibra/composer/bazaar";
import { getTranslations } from "next-intl/server";

import type { ResolvedRefs } from "#/composer/runtime/types";
import type { StorefrontBanner } from "#/lib/data";

import { BannerCarousel } from "../../home/banner-carousel";
import { HeroCarousel } from "../../home/hero";
import type { HomeCategories, HomeTop } from "../../home/load-home";
import { PromoTiles } from "../../home/promo-tiles";
import { PromoBanners } from "../../home/sections";
import { type Aspect, placementBanners } from "../../lib/banners";
import { buildPromoBanners } from "../../lib/home";
import { bannerSizes, CONTAINER_SIZES } from "../../lib/section-width";
import { SectionWidth } from "../../ui/section-width";
import { type HomeContext, type HomeRenderer, homeCategories, homeTop } from "../home/context";
import { EmptySectionPlaceholder } from "../kit";
import { sectionHref } from "../links";

/**
 * The bazaar's banner sections as Composer renderers (owned by the banners builder). A section whose
 * `source` still names a legacy placement renders the shop's `/storefront/placements` banners
 * exactly as the hand-written home did (with the same generated hero / automatic category-discount
 * fallbacks); once its slides were adopted into the design, it renders them: published media
 * resolved by the API, and only the slides a shopper would see right now (switched-off and
 * out-of-window ones are skipped, in the editor's canvas too, so the canvas never shows more than
 * the shop will). In the canvas an empty banner section draws a drop-an-image placeholder instead of
 * nothing, so the merchant can still find and fill it.
 *
 * The hero and the image banner carry a width setting: their banners render inside
 * {@link SectionWidth} (contained or edge to edge). The hero's generated product slides and the
 * canvas placeholders always stay contained.
 */

/** Two wide pair banners side by side; stacked on phones, where they keep their full width. */
const PAIR_GRID_CLASS = "grid-cols-1 sm:grid-cols-2";
const SINGLE_GRID_CLASS = "grid-cols-1";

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
            link_url: sectionHref(slide.link, refs),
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

interface BannerAspect {
    desktop: Aspect;
    mobile: Aspect;
}

/**
 * The slides a shopper sees. A published design arrives with its schedules already applied by the
 * API (per request), so a shopper render needs no clock; the editor's draft is filtered here with
 * the draft render's clock (`context.now`, set only in edit mode).
 */
function visibleSlides(slides: readonly Slide[], now: number | undefined): Slide[] {
    if (now === undefined) return slides.filter((slide) => slide.active !== false);
    return liveSlides(slides, now);
}

/** The section's banners: the legacy placement's, else its own live slides, else none. */
function bannersFor(settings: BannerSettings, top: HomeTop | null, context: HomeContext, aspect: BannerAspect) {
    if (settings.source?.legacy_placement) return top ? placementBanners(top.placements, settings.source.legacy_placement) : null;
    const banners = slidesToBanners(visibleSlides(settings.slides ?? [], context.now), context.refs, context.locale);
    if (banners.length === 0) return null;
    const anyMobile = banners.some((banner) => banner.mobile_image !== null);
    return { banners, desktop: aspect.desktop, mobile: anyMobile ? aspect.mobile : aspect.desktop };
}

/** Canvas only: the outline an empty banner section draws ("drop an image here"). */
async function EmptyBanner({ name, context }: { name: string; context: HomeContext }) {
    if (!context.edit) return null;
    const t = await getTranslations("composer.sections");
    return <EmptySectionPlaceholder label={t(`${name}.label`)} hint={t(`${name}.hint_empty`)} />;
}

const HERO_ASPECT: BannerAspect = { desktop: { width: 1800, height: 500 }, mobile: { width: 1200, height: 600 } };
const TILE_ASPECT: BannerAspect = { desktop: { width: 900, height: 450 }, mobile: { width: 900, height: 450 } };
const PAIR_ASPECT: BannerAspect = { desktop: { width: 1200, height: 400 }, mobile: { width: 1200, height: 600 } };
const IMAGE_ASPECT: BannerAspect = { desktop: { width: 1800, height: 400 }, mobile: { width: 1200, height: 600 } };
/** The image banner inside the page: one column of the container (what `PromoTiles` picks for one tile). */
const IMAGE_CONTAINED_SIZES = { sizes: "(min-width: 1344px) 1296px, 100vw", mobileSizes: "100vw" };

export const BANNER_RENDERERS: Record<string, HomeRenderer> = {
    "bazaar.hero": {
        load: () => homeTop(),
        Component: ({ data, settings, context }) => {
            const top = data as HomeTop;
            const own = settings as BannerSettings;
            const hero = bannersFor(own, top, context, HERO_ASPECT);
            if (hero)
                return (
                    <SectionWidth settings={settings}>
                        <BannerCarousel
                            shop={context.shell.brand.name}
                            banners={hero.banners}
                            desktop={hero.desktop}
                            mobile={hero.mobile}
                            sizes={bannerSizes(sectionWidth(settings), context.edit !== null, CONTAINER_SIZES)}
                        />
                    </SectionWidth>
                );
            if (own.fallback === "none") return <EmptyBanner name="hero" context={context} />;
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
            ) : (
                <EmptyBanner name="promo_tiles" context={context} />
            );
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
            if (own.fallback === "none") return <EmptyBanner name="banner_pair" context={context} />;
            /** The automatic category-discount pair: the 1st pair section takes banners 1–2, the 2nd 3–4, … */
            return <PromoBanners banners={buildPromoBanners(categories.lists).slice(ordinal * 2, ordinal * 2 + 2)} />;
        },
    },
    "bazaar.image_banner": {
        Component: ({ settings, context }) => {
            const image = bannersFor(settings as BannerSettings, null, context, IMAGE_ASPECT);
            return image ? (
                <SectionWidth settings={settings}>
                    <PromoTiles
                        shop={context.shell.brand.name}
                        banners={image.banners}
                        desktop={image.desktop}
                        mobile={image.mobile}
                        gridClass={SINGLE_GRID_CLASS}
                        sizes={bannerSizes(sectionWidth(settings), context.edit !== null, IMAGE_CONTAINED_SIZES)}
                    />
                </SectionWidth>
            ) : (
                <EmptyBanner name="image_banner" context={context} />
            );
        },
    },
};
