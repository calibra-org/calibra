import { getImageProps } from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { preload } from "react-dom";

import { trimSrcSet } from "#/lib/image-srcset";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { type Aspect, aspectValue, type BannerLike, bannerTarget, hasOverlay } from "../lib/banners";
import { ChevronForward } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

/** From this width a banner shows its desktop artwork (Tailwind's `md`); below it, the phone artwork. */
const DESKTOP_FROM = 768;
const MOBILE_QUERY = `(min-width: ${DESKTOP_FROM}px)`;
const PHONE_QUERY = `(max-width: ${DESKTOP_FROM - 1}px)`;

/**
 * The CSS custom properties a banner box reads for its ratio per breakpoint, so every slide and
 * its skeleton share one box: `aspect-(--banner-mobile) md:aspect-(--banner-desktop)`.
 */
export function bannerAspectStyle(desktop: Aspect, mobile: Aspect): CSSProperties {
    return { "--banner-desktop": aspectValue(desktop), "--banner-mobile": aspectValue(mobile) } as CSSProperties;
}

export const BANNER_BOX_CLASS = "aspect-(--banner-mobile) md:aspect-(--banner-desktop)";

/**
 * A banner's artwork as an art-directed `<picture>`: the desktop image from `md` up, the mobile
 * image below it (or the desktop one when the merchant gave none), both resized by the image
 * optimizer from the ORIGINAL upload. The image covers its box, so the box sets the ratio.
 */
/**
 * Optimizer quality for banner artwork: large flat gradients and glossy renders band and smear at
 * the default 75. Must be listed in `images.qualities` (next.config).
 */
const BANNER_QUALITY = 90;

export function BannerPicture({
    banner,
    desktop,
    mobile,
    sizes,
    mobileSizes,
    priority = false,
    alt,
}: {
    banner: Pick<BannerLike, "image" | "mobile_image">;
    desktop: Aspect;
    mobile: Aspect;
    /** `sizes` for the desktop artwork. */
    sizes: string;
    /** `sizes` for the phone artwork. */
    mobileSizes: string;
    priority?: boolean;
    alt: string;
}) {
    const desktopArt = getImageProps({
        src: banner.image.url,
        alt,
        width: banner.image.width ?? desktop.width,
        height: banner.image.height ?? desktop.height,
        sizes,
        quality: BANNER_QUALITY,
    }).props;
    const phone = banner.mobile_image ?? banner.image;
    const { srcSet: phoneSrcSet, ...img } = getImageProps({
        src: phone.url,
        alt,
        width: phone.width ?? mobile.width,
        height: phone.height ?? mobile.height,
        sizes: mobileSizes,
        quality: BANNER_QUALITY,
        loading: priority ? "eager" : "lazy",
        fetchPriority: priority ? "high" : undefined,
    }).props;
    /** Only the widths each art can be picked at (desktop from `md`, phone below it), at most 2x. */
    const desktopSrcSet = trimSrcSet(desktopArt.srcSet, sizes, 2, { min: DESKTOP_FROM, max: 1920 });
    const phoneSet = trimSrcSet(phoneSrcSet, mobileSizes, 2, { min: 320, max: DESKTOP_FROM - 1 });
    if (priority) {
        /**
         * The LCP banner: preload whichever art this viewport will show from the document head, so
         * the download starts before the carousel's markup is parsed.
         */
        preload(desktopArt.src, {
            as: "image",
            imageSrcSet: desktopSrcSet,
            imageSizes: sizes,
            media: MOBILE_QUERY,
            fetchPriority: "high",
        });
        preload(img.src, {
            as: "image",
            imageSrcSet: phoneSet,
            imageSizes: mobileSizes,
            media: PHONE_QUERY,
            fetchPriority: "high",
        });
    }
    return (
        <picture className="contents">
            <source media={MOBILE_QUERY} srcSet={desktopSrcSet} sizes={sizes} />
            {/* oxlint-disable-next-line nextjs/no-img-element -- art direction needs a raw <img> inside <picture>; its props come from next/image's getImageProps (optimizer URLs, srcset, sizes) */}
            <img {...img} srcSet={phoneSet} alt={alt} className="absolute inset-0 size-full object-cover" />
        </picture>
    );
}

/**
 * The clickable shell of a banner: a locale-aware link for a shop path, a plain link for an
 * absolute URL, or an inert box when the banner links nowhere.
 */
export function BannerLink({
    link,
    label,
    className,
    children,
}: {
    link: string | null;
    label: string;
    className?: string;
    children: ReactNode;
}) {
    const target = bannerTarget(link);
    const classes = cn("relative block overflow-hidden", target && FOCUS_RING, className);
    if (target?.kind === "internal") {
        return (
            <ShopLink href={target.href as never} aria-label={label} className={classes}>
                {children}
            </ShopLink>
        );
    }
    if (target?.kind === "external") {
        return (
            <a href={target.href} aria-label={label} className={classes}>
                {children}
            </a>
        );
    }
    return <div className={classes}>{children}</div>;
}

/**
 * The merchant's optional overlay copy on top of the artwork: a soft scrim from the start edge,
 * title, subtitle and a CTA pill. Artwork-only banners render nothing here.
 */
export function BannerOverlay({
    banner,
    size = "lg",
}: {
    banner: Pick<BannerLike, "title" | "subtitle" | "cta_label">;
    size?: "lg" | "sm";
}) {
    if (!hasOverlay(banner)) return null;
    const large = size === "lg";
    return (
        <div aria-hidden="true" className="absolute inset-0 flex items-center">
            <span className="absolute inset-y-0 start-0 w-3/4 bg-linear-to-r from-foreground/60 via-foreground/25 to-transparent rtl:bg-linear-to-l" />
            <div
                className={cn(
                    "relative flex flex-col items-start text-surface",
                    large
                        ? "max-w-[52%] gap-1.5 sm:max-w-[60%] ps-5 sm:ps-8 lg:max-w-[46%] lg:gap-3 lg:ps-14 bleed-ps-arrows"
                        : "max-w-[70%] gap-1 ps-3 lg:ps-4 bleed-ps",
                )}
            >
                {banner.title ? (
                    <p
                        className={cn(
                            "font-black text-balance [text-shadow:0_1px_12px_rgb(0_0_0/0.25)]",
                            large
                                ? "text-title leading-8 sm:text-headline lg:text-display lg:leading-[2.75rem]"
                                : "text-body leading-6 lg:text-title-sm",
                        )}
                    >
                        <bdi>{banner.title}</bdi>
                    </p>
                ) : null}
                {banner.subtitle ? (
                    <p
                        className={cn(
                            "line-clamp-2 text-surface/90",
                            large ? "text-body-sm sm:text-body lg:text-title-sm" : "text-caption lg:text-body-sm",
                        )}
                    >
                        <bdi>{banner.subtitle}</bdi>
                    </p>
                ) : null}
                {banner.cta_label ? (
                    <span
                        className={cn(
                            "mt-1 inline-flex items-center gap-1 rounded-pill bg-surface font-bold text-foreground shadow-xs",
                            large ? "h-9 px-4 text-body-sm lg:h-11 lg:px-5 lg:text-body" : "h-7 px-3 text-caption",
                        )}
                    >
                        <bdi>{banner.cta_label}</bdi>
                        <ChevronForward className="size-3.5" />
                    </span>
                ) : null}
            </div>
        </div>
    );
}
