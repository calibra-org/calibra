/**
 * Pure rules for the merchant's merchandising banners (`GET /storefront/placements`): which placement
 * feeds which home section, the artwork ratio per breakpoint, where a banner links to and how the
 * promo tiles lay out. Shapes are structural so the tests need no SDK types.
 */

export interface Aspect {
    width: number;
    height: number;
}

export interface BannerArtwork {
    url: string;
    width: number | null;
    height: number | null;
}

export interface BannerLike {
    id: number;
    link_url: string | null;
    alt: string;
    title: string | null;
    subtitle: string | null;
    cta_label: string | null;
    image: BannerArtwork;
    mobile_image: BannerArtwork | null;
}

export interface PlacementLike<B extends BannerLike = BannerLike> {
    key: string;
    layout: string;
    desktop_aspect: Aspect;
    mobile_aspect: Aspect;
    banners: B[];
}

/** The live banners of one placement, or an empty list when the shop has none (or the API failed). */
export function placementBanners<B extends BannerLike>(
    placements: readonly PlacementLike<B>[],
    key: string,
): { banners: B[]; desktop: Aspect; mobile: Aspect } | null {
    const placement = placements.find((p) => p.key === key);
    if (!placement || placement.banners.length === 0) return null;
    return { banners: placement.banners, ...artDirection(placement) };
}

/**
 * The box ratio per breakpoint. Phones get the placement's taller mobile ratio only when at least
 * one banner brings mobile artwork; otherwise every slide keeps the desktop ratio on phones too, so
 * desktop-only artwork is never cropped to a ratio it was not drawn for.
 */
export function artDirection(placement: Pick<PlacementLike, "desktop_aspect" | "mobile_aspect" | "banners">): {
    desktop: Aspect;
    mobile: Aspect;
} {
    const anyMobile = placement.banners.some((banner) => banner.mobile_image !== null);
    return { desktop: placement.desktop_aspect, mobile: anyMobile ? placement.mobile_aspect : placement.desktop_aspect };
}

/** `width / height` as a CSS `aspect-ratio` value. */
export function aspectValue(aspect: Aspect): string {
    return `${aspect.width} / ${aspect.height}`;
}

export type BannerTarget = { kind: "internal"; href: string } | { kind: "external"; href: string } | null;

/**
 * Where a banner goes: a shop path stays inside the app (locale-aware link), an absolute http(s) URL
 * leaves it, anything else (missing, protocol-relative, another scheme) is not a link.
 */
export function bannerTarget(link: string | null | undefined): BannerTarget {
    const value = link?.trim();
    if (!value) return null;
    if (value.startsWith("/"))
        return value.startsWith("//") || value.startsWith("/\\") ? null : { kind: "internal", href: value };
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:" ? { kind: "external", href: url.toString() } : null;
    } catch {
        return null;
    }
}

/** The accessible name of a banner: its alt text, else its title, else the caller's generic label. */
export function bannerLabel(banner: Pick<BannerLike, "alt" | "title">, fallback: string): string {
    return banner.alt.trim() || banner.title?.trim() || fallback;
}

/** Whether the banner carries overlay copy (many are pure artwork and must show none). */
export function hasOverlay(banner: Pick<BannerLike, "title" | "subtitle" | "cta_label">): boolean {
    return Boolean(banner.title?.trim() || banner.subtitle?.trim() || banner.cta_label?.trim());
}

/**
 * Promo tile columns: two per row on phones (the reference marketplace's 2×2 quad), and on desktop
 * one row of all of them (2, 3 or 4). A single tile spans the row.
 */
export function promoGridClass(count: number): string {
    if (count <= 1) return "grid-cols-1";
    if (count === 3) return "grid-cols-2 lg:grid-cols-3 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1";
    if (count >= 4) return "grid-cols-2 lg:grid-cols-4";
    return "grid-cols-2";
}

/**
 * The best image the catalog payload offers for a large product shot: the full-size featured image
 * when the API sends it, else the first gallery rendition (~300px), else the card thumbnail.
 */
export function largeProductImage(product: {
    featured_image?: { url?: string | null } | null;
    gallery_image_urls?: readonly string[] | null;
    featured_image_url?: string | null;
}): string | null {
    return product.featured_image?.url || product.gallery_image_urls?.[0] || product.featured_image_url || null;
}
