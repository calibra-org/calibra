import { BaseTransformer } from "@adonisjs/core/transformers";

import type Banner from "#models/banner";
import type Media from "#models/media";
import { pickVariantUrl } from "#services/media_variants";
import { bannerStatus } from "#services/merchandising/placements";
import { pickTranslation } from "#transformers/i18n_helpers";

/** An artwork reference: the ORIGINAL object URL (the storefront resizes) and its pixel size. */
export interface BannerImage {
    url: string;
    width: number | null;
    height: number | null;
}

/** One storefront banner, with its schedule window kept for the per-request filter. */
export interface StorefrontBannerEntry {
    placement: string;
    starts_at: string | null;
    ends_at: string | null;
    banner: {
        id: number;
        link_url: string | null;
        alt: string;
        title: string | null;
        subtitle: string | null;
        cta_label: string | null;
        image: BannerImage;
        mobile_image: BannerImage | null;
    };
}

function image(media: Media | null | undefined): BannerImage | null {
    if (!media) return null;
    return { url: media.url, width: media.width ?? null, height: media.height ?? null };
}

/** The admin preview rendition: the ~1024px `large` variant when there is one, else the original. */
function previewUrl(media: Media): string {
    return pickVariantUrl(media, "large") ?? media.url;
}

function adminMedia(media: Media | null | undefined) {
    if (!media) return null;
    return {
        id: Number(media.id),
        url: media.url,
        preview_url: previewUrl(media),
        width: media.width ?? null,
        height: media.height ?? null,
    };
}

/**
 * Banner response shapes. `forAdmin` is the editable row (every translation, the media with a
 * preview rendition, the schedule and the computed status); `forStorefront` is the public row for
 * one locale — never the `thumbnail` variant, always the original artwork plus its size.
 */
export default class BannerTransformer extends BaseTransformer<Banner> {
    toObject() {
        return this.forAdmin(new Date());
    }

    forAdmin(now: Date) {
        const b = this.resource;
        const desktop = b.desktopMediaId === null ? null : (b.desktopMedia ?? null);
        const mobile = b.mobileMediaId === null ? null : (b.mobileMedia ?? null);
        return {
            id: Number(b.id),
            placement: b.placement,
            position: b.position,
            is_active: b.isActive,
            status: bannerStatus(
                {
                    isActive: b.isActive,
                    hasDesktopImage: desktop !== null,
                    startsAt: b.startsAt?.toJSDate() ?? null,
                    endsAt: b.endsAt?.toJSDate() ?? null,
                },
                now,
            ),
            link_url: b.linkUrl,
            starts_at: b.startsAt?.toUTC().toISO() ?? null,
            ends_at: b.endsAt?.toUTC().toISO() ?? null,
            desktop_media: adminMedia(desktop),
            mobile_media: adminMedia(mobile),
            translations: [...(b.translations ?? [])]
                .sort((x, y) => x.locale.localeCompare(y.locale))
                .map((row) => ({
                    locale: row.locale,
                    alt: row.alt,
                    title: row.title,
                    subtitle: row.subtitle,
                    cta_label: row.ctaLabel,
                })),
            created_at: b.createdAt?.toUTC().toISO() ?? null,
            updated_at: b.updatedAt?.toUTC().toISO() ?? null,
        };
    }

    /**
     * `null` when the desktop artwork is gone — such a banner is never shown. `href` is the banner's
     * link already resolved for the locale and template (`banner_links.ts`); `null` = no link.
     */
    forStorefront(locale: string, href: string | null = this.resource.linkUrl): StorefrontBannerEntry | null {
        const b = this.resource;
        const desktop = image(b.desktopMediaId === null ? null : b.desktopMedia);
        if (desktop === null) return null;
        const copy = pickTranslation(b.translations, locale);
        return {
            placement: b.placement,
            starts_at: b.startsAt?.toUTC().toISO() ?? null,
            ends_at: b.endsAt?.toUTC().toISO() ?? null,
            banner: {
                id: Number(b.id),
                link_url: href,
                alt: copy?.alt ?? "",
                title: copy?.title ?? null,
                subtitle: copy?.subtitle ?? null,
                cta_label: copy?.ctaLabel ?? null,
                image: desktop,
                mobile_image: image(b.mobileMediaId === null ? null : b.mobileMedia),
            },
        };
    }
}
